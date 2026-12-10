const defaultDb = require('../config/db');
const { normalizeUuid, buildPaginationMeta, resolveWhitelistedSort } = require('../utils/query.util');
const {
    MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    moneyToCents,
    centsToMoney,
    signedCentsToMoney,
} = require('../utils/money.util');

const PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);

const PRODUCT_SALES_SORT_COLUMNS = Object.freeze({
    total_units_sold: 'total_units_sold',
    standalone_units_sold: 'standalone_units_sold',
    package_component_units_sold: 'package_component_units_sold',
    standalone_revenue: 'standalone_revenue',
    product_name: 'product_name',
});

const STOCK_UTILIZATION_SORT_COLUMNS = Object.freeze({
    stock_date: 'stock_date',
    allocated_stock: 'allocated_stock',
    received_stock: 'received_stock',
    sold_quantity: 'sold_quantity',
    remaining_stock: 'remaining_stock',
    sales_revenue: 'sales_revenue',
    product_name: 'product_name',
});

function parseAggregateCents(value, label = 'Nominal agregat') {
    const str = value === null || value === undefined ? '0.00' : String(value);
    return moneyToCents(str, label, {
        maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    });
}

function calculatePercent(numeratorBigInt, denominatorBigInt) {
    if (typeof denominatorBigInt !== 'bigint' || denominatorBigInt <= 0n) {
        return null;
    }
    const sign = numeratorBigInt < 0n ? -1 : 1;
    const absNum = numeratorBigInt < 0n ? -numeratorBigInt : numeratorBigInt;
    const bps = (absNum * 10000n + denominatorBigInt / 2n) / denominatorBigInt;
    if (bps === 0n) {
        return 0;
    }
    return sign * (Number(bps) / 100);
}

function normalizeScopeFilters(raw = {}) {
    return {
        fromDate: raw.fromDate ?? raw.from_date ?? null,
        toDate: raw.toDate ?? raw.to_date ?? null,
        channelId: raw.channelId ? normalizeUuid(raw.channelId) : raw.channel_id ? normalizeUuid(raw.channel_id) : null,
        channelKind: raw.channelKind ?? raw.channel_kind ?? null,
        partnerId: raw.partnerId ? normalizeUuid(raw.partnerId) : raw.partner_id ? normalizeUuid(raw.partner_id) : null,
        branchId: raw.branchId ? normalizeUuid(raw.branchId) : raw.branch_id ? normalizeUuid(raw.branch_id) : null,
        eventId: raw.eventId ? normalizeUuid(raw.eventId) : raw.event_id ? normalizeUuid(raw.event_id) : null,
        periodId: raw.periodId ? normalizeUuid(raw.periodId) : raw.period_id ? normalizeUuid(raw.period_id) : null,
        paymentMethod: raw.paymentMethod ?? raw.payment_method ?? null,
    };
}

function serializeFilters(filters, extras = {}) {
    return {
        from_date: filters.fromDate,
        to_date: filters.toDate,
        channel_id: filters.channelId,
        channel_kind: filters.channelKind,
        partner_id: filters.partnerId,
        branch_id: filters.branchId,
        event_id: filters.eventId,
        period_id: filters.periodId,
        ...extras,
    };
}

function buildSalesWhereClause(filters, { postedOnly = false } = {}) {
    const conditions = [];
    const params = [];

    if (postedOnly) {
        conditions.push(`s.status = 'POSTED'`);
    }
    if (filters.fromDate) {
        params.push(filters.fromDate);
        conditions.push(`s.transaction_date >= $${params.length}::date`);
    }
    if (filters.toDate) {
        params.push(filters.toDate);
        conditions.push(`s.transaction_date <= $${params.length}::date`);
    }
    if (filters.channelId) {
        params.push(filters.channelId);
        conditions.push(`s.channel_id = $${params.length}`);
    }
    if (filters.channelKind) {
        params.push(filters.channelKind);
        conditions.push(`sc.channel_kind = $${params.length}::public.channel_kind`);
    }
    if (filters.partnerId) {
        params.push(filters.partnerId);
        conditions.push(`br.partner_id = $${params.length}`);
    }
    if (filters.branchId) {
        params.push(filters.branchId);
        conditions.push(`s.branch_id = $${params.length}`);
    }
    if (filters.eventId) {
        params.push(filters.eventId);
        conditions.push(`ep.event_id = $${params.length}`);
    }
    if (filters.periodId) {
        params.push(filters.periodId);
        conditions.push(`s.period_id = $${params.length}`);
    }
    if (filters.paymentMethod) {
        params.push(filters.paymentMethod);
        conditions.push(`s.payment_method = $${params.length}::public.payment_method`);
    }

    return {
        whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
        params,
    };
}

function buildSalesBaseCte(whereSql) {
    return `
        filtered_sales AS (
            SELECT s.id,
                   s.channel_id,
                   sc.name AS channel_name,
                   sc.channel_kind,
                   s.branch_id,
                   br.name AS branch_name,
                   br.branch_code,
                   br.city AS branch_city,
                   br.partner_id,
                   cp.name AS partner_name,
                   s.period_id,
                   ep.event_id,
                   ev.name AS event_name,
                   ep.location AS period_location,
                   ep.starts_at AS period_starts_at,
                   ep.ends_at AS period_ends_at,
                   s.transaction_date,
                   s.payment_method,
                   s.status,
                   s.total_amount
            FROM public.sales s
            JOIN public.sales_channels sc ON sc.id = s.channel_id
            LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
            LEFT JOIN public.consignment_partners cp ON cp.id = br.partner_id
            LEFT JOIN public.event_periods ep ON ep.id = s.period_id
            LEFT JOIN public.events ev ON ev.id = ep.event_id
            ${whereSql}
        ),
        sale_hpp AS (
            SELECT si.sale_id,
                   COALESCE(SUM(si.hpp_total), 0)::numeric(26, 2) AS hpp_total
            FROM public.sale_items si
            JOIN filtered_sales fs ON fs.id = si.sale_id
            WHERE fs.status = 'POSTED'
            GROUP BY si.sale_id
        )
    `;
}

function formatSalesMetricRow(row) {
    const revenueCents = parseAggregateCents(row?.total_revenue, 'Total pendapatan');
    const hppCents = parseAggregateCents(row?.total_hpp, 'Total HPP');
    const grossProfitCents = revenueCents - hppCents;
    return {
        posted_transactions: Number(row?.posted_transactions) || 0,
        void_transactions: Number(row?.void_transactions) || 0,
        total_revenue: centsToMoney(revenueCents),
        total_hpp: centsToMoney(hppCents),
        gross_profit: signedCentsToMoney(grossProfitCents),
        gross_margin_pct: calculatePercent(grossProfitCents, revenueCents),
        _revenueCents: revenueCents,
        _hppCents: hppCents,
        _grossProfitCents: grossProfitCents,
    };
}

function stripInternalCents(obj) {
    const clean = { ...obj };
    delete clean._revenueCents;
    delete clean._hppCents;
    delete clean._grossProfitCents;
    return clean;
}

function determineExpenseScope(filters) {
    const hasScopeFilter = Boolean(
        filters.channelId ||
            filters.channelKind ||
            filters.partnerId ||
            filters.branchId ||
            filters.eventId ||
            filters.periodId
    );
    if (!hasScopeFilter) {
        return { hasScopeFilter: false, include: true, conditions: [], params: [] };
    }
    if (filters.channelId) {
        return {
            hasScopeFilter: true,
            include: false,
            conditions: [],
            params: [],
            reason:
                'Pengeluaran tidak memiliki relasi langsung ke channel_id, sehingga pengeluaran diset 0.00 pada filter cakupan ini.',
        };
    }
    if (filters.periodId || filters.eventId || filters.channelKind === 'EVENT') {
        const conditions = [];
        const params = [];
        if (filters.periodId) {
            params.push(filters.periodId);
            conditions.push(`e.period_id = $${params.length}`);
        }
        if (filters.eventId) {
            params.push(filters.eventId);
            conditions.push(`ep.event_id = $${params.length}`);
        }
        if (conditions.length === 0) {
            conditions.push('e.period_id IS NOT NULL');
        }
        return {
            hasScopeFilter: true,
            include: true,
            conditions,
            params,
        };
    }
    if (filters.branchId || filters.partnerId || filters.channelKind === 'CONSIGNMENT') {
        const conditions = [];
        const params = [];
        if (filters.branchId) {
            params.push(filters.branchId);
            conditions.push(`e.branch_id = $${params.length}`);
        }
        if (filters.partnerId) {
            params.push(filters.partnerId);
            conditions.push(`b.partner_id = $${params.length}`);
        }
        if (conditions.length === 0) {
            conditions.push('e.branch_id IS NOT NULL');
        }
        return {
            hasScopeFilter: true,
            include: true,
            conditions,
            params,
        };
    }
    return {
        hasScopeFilter: true,
        include: false,
        conditions: [],
        params: [],
        reason:
            'Pengeluaran tidak memiliki relasi langsung ke kanal non-event & non-konsinyasi, sehingga pengeluaran diset 0.00 pada filter cakupan ini.',
    };
}

function createReportService({ db = defaultDb } = {}) {
    async function runReadOnlySnapshot(fn) {
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
            inTransaction = true;

            const result = await fn(client);

            await client.query('COMMIT');
            inTransaction = false;
            return result;
        } catch (err) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((rbErr) => {
                    rollbackError = rbErr;
                });
                inTransaction = false;
            }
            throw err;
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }
    }

    async function getFinancialSummary(rawFilters = {}) {
        const filters = normalizeScopeFilters(rawFilters);
        const { whereSql: salesWhereSql, params: salesParams } = buildSalesWhereClause(filters);
        const salesBaseCte = buildSalesBaseCte(salesWhereSql);
        const expenseScope = determineExpenseScope(filters);
        const scopeMode = expenseScope.hasScopeFilter ? 'SCOPED' : 'GLOBAL';

        return runReadOnlySnapshot(async (client) => {
            // Block 1: Sales Gross Profit (single materialized CTE pass)
            const {
                rows: [salesAggRow],
            } = await client.query(
                `WITH ${salesBaseCte},
                 sales_enriched AS MATERIALIZED (
                    SELECT fs.channel_id,
                           fs.channel_name,
                           fs.channel_kind,
                           fs.payment_method,
                           fs.status,
                           fs.total_amount,
                           COALESCE(sh.hpp_total, 0)::numeric(26, 2) AS hpp_total
                    FROM filtered_sales fs
                    LEFT JOIN sale_hpp sh ON sh.sale_id = fs.id
                 ),
                 overall_agg AS (
                    SELECT COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                 ),
                 channel_agg AS (
                    SELECT channel_id,
                           channel_name,
                           channel_kind,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                    GROUP BY channel_id, channel_name, channel_kind
                    ORDER BY SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END) DESC, channel_name ASC
                    LIMIT 200
                 ),
                 payment_agg AS (
                    SELECT payment_method,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                    GROUP BY payment_method
                 )
                 SELECT (SELECT row_to_json(o) FROM overall_agg o) AS overall,
                        COALESCE((SELECT json_agg(c) FROM channel_agg c), '[]'::json) AS by_channel,
                        COALESCE((SELECT json_agg(p) FROM payment_agg p), '[]'::json) AS by_payment_method`,
                salesParams
            );

            const salesOverall = formatSalesMetricRow(salesAggRow?.overall || null);
            const channelRows = Array.isArray(salesAggRow?.by_channel) ? salesAggRow.by_channel : [];
            const salesPaymentRows = Array.isArray(salesAggRow?.by_payment_method)
                ? salesAggRow.by_payment_method
                : [];
            const salesPaymentMap = new Map(
                salesPaymentRows.map((row) => [row.payment_method, formatSalesMetricRow(row)])
            );

            // Incomes (GLOBAL scope only)
            let incomeCategoryRows = [];
            const incomePaymentMap = new Map();

            if (!expenseScope.hasScopeFilter) {
                const incConditions = [`i.status = 'POSTED'`];
                const incParams = [];
                if (filters.fromDate) {
                    incParams.push(filters.fromDate);
                    incConditions.push(`i.transaction_date >= $${incParams.length}::date`);
                }
                if (filters.toDate) {
                    incParams.push(filters.toDate);
                    incConditions.push(`i.transaction_date <= $${incParams.length}::date`);
                }
                const incWhereSql = `WHERE ${incConditions.join(' AND ')}`;

                const catRes = await client.query(
                    `SELECT ic.id AS category_id,
                            ic.name AS category_name,
                            ic.income_class,
                            COUNT(*)::int AS posted_transactions,
                            COALESCE(SUM(i.amount), 0)::numeric(26, 2) AS total_amount
                     FROM public.incomes i
                     JOIN public.income_categories ic ON ic.id = i.category_id
                     ${incWhereSql}
                     GROUP BY ic.id, ic.name, ic.income_class
                     ORDER BY total_amount DESC, ic.name ASC
                     LIMIT 500`,
                    incParams
                );
                incomeCategoryRows = catRes.rows;

                const payRes = await client.query(
                    `SELECT i.payment_method,
                            COALESCE(SUM(i.amount) FILTER (WHERE ic.income_class = 'OTHER_REVENUE'), 0)::numeric(26, 2) AS other_revenue,
                            COALESCE(SUM(i.amount) FILTER (WHERE ic.income_class = 'CAPITAL'), 0)::numeric(26, 2) AS capital_inflow
                     FROM public.incomes i
                     JOIN public.income_categories ic ON ic.id = i.category_id
                     ${incWhereSql}
                     GROUP BY i.payment_method`,
                    incParams
                );
                for (const row of payRes.rows) {
                    incomePaymentMap.set(row.payment_method, {
                        otherRevenueCents: parseAggregateCents(row.other_revenue, 'Pemasukan lain'),
                        capitalInflowCents: parseAggregateCents(row.capital_inflow, 'Modal masuk'),
                    });
                }
            }

            // Expenses (GLOBAL or matching event/consignment scope)
            let expenseCategoryRows = [];
            const expensePaymentMap = new Map();

            if (expenseScope.include) {
                const expConditions = [`e.status = 'POSTED'`, ...expenseScope.conditions];
                const expParams = [...expenseScope.params];
                if (filters.fromDate) {
                    expParams.push(filters.fromDate);
                    expConditions.push(`e.transaction_date >= $${expParams.length}::date`);
                }
                if (filters.toDate) {
                    expParams.push(filters.toDate);
                    expConditions.push(`e.transaction_date <= $${expParams.length}::date`);
                }
                const expWhereSql = `WHERE ${expConditions.join(' AND ')}`;

                const expCatRes = await client.query(
                    `SELECT ec.id AS category_id,
                            ec.name AS category_name,
                            ec.report_treatment,
                            COUNT(*)::int AS posted_transactions,
                            COALESCE(SUM(e.amount), 0)::numeric(26, 2) AS total_amount
                     FROM public.expenses e
                     JOIN public.expense_categories ec ON ec.id = e.category_id
                     LEFT JOIN public.event_periods ep ON ep.id = e.period_id
                     LEFT JOIN public.consignment_branches b ON b.id = e.branch_id
                     ${expWhereSql}
                     GROUP BY ec.id, ec.name, ec.report_treatment
                     ORDER BY total_amount DESC, ec.name ASC
                     LIMIT 500`,
                    expParams
                );
                expenseCategoryRows = expCatRes.rows;

                const expPayRes = await client.query(
                    `SELECT e.payment_method,
                            COUNT(*)::int AS expense_transactions,
                            COALESCE(SUM(e.amount), 0)::numeric(26, 2) AS total_cash_out
                     FROM public.expenses e
                     JOIN public.expense_categories ec ON ec.id = e.category_id
                     LEFT JOIN public.event_periods ep ON ep.id = e.period_id
                     LEFT JOIN public.consignment_branches b ON b.id = e.branch_id
                     ${expWhereSql}
                     GROUP BY e.payment_method`,
                    expParams
                );
                for (const row of expPayRes.rows) {
                    expensePaymentMap.set(row.payment_method, {
                        expenseTransactions: Number(row.expense_transactions) || 0,
                        totalCashOutCents: parseAggregateCents(row.total_cash_out, 'Pengeluaran kas'),
                    });
                }
            }

            let otherRevenueCents = 0n;
            let capitalInflowCents = 0n;
            const incomesByCategory = incomeCategoryRows.map((row) => {
                const amountCents = parseAggregateCents(row.total_amount, 'Total pemasukan kategori');
                if (row.income_class === 'OTHER_REVENUE') {
                    otherRevenueCents += amountCents;
                } else if (row.income_class === 'CAPITAL') {
                    capitalInflowCents += amountCents;
                }
                return {
                    category_id: row.category_id,
                    category_name: row.category_name,
                    income_class: row.income_class,
                    posted_transactions: Number(row.posted_transactions) || 0,
                    total_amount: centsToMoney(amountCents),
                };
            });

            let operatingExpenseCents = 0n;
            let cogsPurchaseCents = 0n;
            let ownerDrawCents = 0n;
            let unclassifiedExpenseCents = 0n;
            let unclassifiedExpenseTransactions = 0;

            const expensesByCategory = expenseCategoryRows.map((row) => {
                const amountCents = parseAggregateCents(row.total_amount, 'Total pengeluaran kategori');
                const txCount = Number(row.posted_transactions) || 0;
                if (row.report_treatment === 'OPERATING_EXPENSE') {
                    operatingExpenseCents += amountCents;
                } else if (row.report_treatment === 'COGS_PURCHASE') {
                    cogsPurchaseCents += amountCents;
                } else if (row.report_treatment === 'OWNER_DRAW_OR_PETTY_CASH') {
                    ownerDrawCents += amountCents;
                } else {
                    unclassifiedExpenseCents += amountCents;
                    unclassifiedExpenseTransactions += txCount;
                }
                return {
                    category_id: row.category_id,
                    category_name: row.category_name,
                    report_treatment: row.report_treatment ?? null,
                    posted_transactions: txCount,
                    total_amount: centsToMoney(amountCents),
                };
            });

            const estimatedOperatingProfitCents =
                salesOverall._grossProfitCents + otherRevenueCents - operatingExpenseCents;

            const totalCashInCents =
                salesOverall._revenueCents + otherRevenueCents + capitalInflowCents;
            const totalCashOutCents =
                operatingExpenseCents +
                cogsPurchaseCents +
                ownerDrawCents +
                unclassifiedExpenseCents;
            const netCashFlowCents = totalCashInCents - totalCashOutCents;

            const salesByPaymentMethod = [];
            const cashFlowByPaymentMethod = [];

            for (const method of PAYMENT_METHODS) {
                const sMetric = salesPaymentMap.get(method) || formatSalesMetricRow(null);
                salesByPaymentMethod.push({
                    payment_method: method,
                    ...stripInternalCents(sMetric),
                });

                const incMetric = incomePaymentMap.get(method) || {
                    otherRevenueCents: 0n,
                    capitalInflowCents: 0n,
                };
                const expMetric = expensePaymentMap.get(method) || {
                    expenseTransactions: 0,
                    totalCashOutCents: 0n,
                };
                const methodCashInCents =
                    sMetric._revenueCents + incMetric.otherRevenueCents + incMetric.capitalInflowCents;
                const methodCashOutCents = expMetric.totalCashOutCents;
                const methodNetCents = methodCashInCents - methodCashOutCents;

                cashFlowByPaymentMethod.push({
                    payment_method: method,
                    sales_transactions: sMetric.posted_transactions,
                    sales_revenue: sMetric.total_revenue,
                    other_revenue: centsToMoney(incMetric.otherRevenueCents),
                    capital_inflow: centsToMoney(incMetric.capitalInflowCents),
                    total_cash_in: centsToMoney(methodCashInCents),
                    expense_transactions: expMetric.expenseTransactions,
                    total_cash_out: centsToMoney(methodCashOutCents),
                    net_cash_flow: signedCentsToMoney(methodNetCents),
                });
            }

            const warnings = [];
            if (expenseScope.hasScopeFilter) {
                warnings.push(
                    'Pemasukan non-penjualan (OTHER_REVENUE/CAPITAL) tidak dialokasikan ke cakupan spesifik, sehingga diset 0.00 pada filter ini.'
                );
                if (!expenseScope.include && expenseScope.reason) {
                    warnings.push(expenseScope.reason);
                }
            }
            if (unclassifiedExpenseTransactions > 0) {
                warnings.push(
                    'Terdapat transaksi pengeluaran dengan kategori report_treatment NULL yang tidak dimasukkan ke estimasi laba operasional; silakan klasifikasikan kategori terlebih dahulu.'
                );
            }

            return {
                filters: serializeFilters(filters),
                scope_mode: scopeMode,
                warnings,
                sales_gross_profit: {
                    ...stripInternalCents(salesOverall),
                    by_channel: channelRows.map((row) => ({
                        channel_id: row.channel_id,
                        channel_name: row.channel_name,
                        channel_kind: row.channel_kind,
                        ...stripInternalCents(formatSalesMetricRow(row)),
                    })),
                    by_payment_method: salesByPaymentMethod,
                },
                operating_profit_estimate: {
                    sales_gross_profit: salesOverall.gross_profit,
                    other_revenue: centsToMoney(otherRevenueCents),
                    operating_expense: centsToMoney(operatingExpenseCents),
                    estimated_operating_profit: signedCentsToMoney(estimatedOperatingProfitCents),
                    excluded_capital_inflow: centsToMoney(capitalInflowCents),
                    excluded_cogs_purchase: centsToMoney(cogsPurchaseCents),
                    excluded_owner_draw_or_petty_cash: centsToMoney(ownerDrawCents),
                    unclassified_expense_amount: centsToMoney(unclassifiedExpenseCents),
                    unclassified_expense_transactions: unclassifiedExpenseTransactions,
                    has_unclassified_expenses: unclassifiedExpenseTransactions > 0,
                    incomes_by_category: incomesByCategory,
                    expenses_by_category: expensesByCategory,
                },
                cash_flow: {
                    cash_in: {
                        sales_revenue: salesOverall.total_revenue,
                        other_revenue: centsToMoney(otherRevenueCents),
                        capital_inflow: centsToMoney(capitalInflowCents),
                        total_cash_in: centsToMoney(totalCashInCents),
                    },
                    cash_out: {
                        operating_expense: centsToMoney(operatingExpenseCents),
                        cogs_purchase: centsToMoney(cogsPurchaseCents),
                        owner_draw_or_petty_cash: centsToMoney(ownerDrawCents),
                        unclassified_expense: centsToMoney(unclassifiedExpenseCents),
                        total_cash_out: centsToMoney(totalCashOutCents),
                    },
                    net_cash_flow: signedCentsToMoney(netCashFlowCents),
                    by_payment_method: cashFlowByPaymentMethod,
                },
            };
        });
    }

    async function getSalesBreakdown(rawFilters = {}) {
        const filters = normalizeScopeFilters(rawFilters);
        const { whereSql, params } = buildSalesWhereClause(filters);
        const salesBaseCte = buildSalesBaseCte(whereSql);

        return runReadOnlySnapshot(async (client) => {
            const {
                rows: [breakdownAggRow],
            } = await client.query(
                `WITH ${salesBaseCte},
                 sales_enriched AS MATERIALIZED (
                    SELECT fs.channel_id,
                           fs.channel_name,
                           fs.channel_kind,
                           fs.payment_method,
                           fs.partner_id,
                           fs.partner_name,
                           fs.branch_id,
                           fs.branch_name,
                           fs.branch_code,
                           fs.branch_city,
                           fs.event_id,
                           fs.event_name,
                           fs.period_id,
                           fs.period_location,
                           fs.period_starts_at,
                           fs.period_ends_at,
                           fs.transaction_date,
                           fs.status,
                           fs.total_amount,
                           COALESCE(sh.hpp_total, 0)::numeric(26, 2) AS hpp_total
                    FROM filtered_sales fs
                    LEFT JOIN sale_hpp sh ON sh.sale_id = fs.id
                 ),
                 summary_agg AS (
                    SELECT COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                 ),
                 channel_agg AS (
                    SELECT channel_id,
                           channel_name,
                           channel_kind,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                    GROUP BY channel_id, channel_name, channel_kind
                    ORDER BY SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END) DESC, channel_name ASC
                    LIMIT 200
                 ),
                 payment_agg AS (
                    SELECT payment_method,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                    GROUP BY payment_method
                 ),
                 branch_agg AS (
                    SELECT partner_id,
                           partner_name,
                           branch_id,
                           branch_name,
                           branch_code,
                           branch_city,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                    WHERE branch_id IS NOT NULL
                    GROUP BY partner_id, partner_name, branch_id, branch_name, branch_code, branch_city
                    ORDER BY SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END) DESC, partner_name ASC, branch_name ASC
                    LIMIT 500
                 ),
                 period_agg AS (
                    SELECT event_id,
                           event_name,
                           period_id,
                           period_location,
                           to_char(period_starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS starts_at,
                           to_char(period_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ends_at,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                    WHERE period_id IS NOT NULL
                    GROUP BY event_id, event_name, period_id, period_location, period_starts_at, period_ends_at
                    ORDER BY period_starts_at DESC, event_name ASC
                    LIMIT 200
                 ),
                 recent_dates AS (
                    SELECT transaction_date AS raw_date,
                           to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_transactions,
                           COUNT(*) FILTER (WHERE status = 'VOID')::int AS void_transactions,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_amount ELSE 0 END), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(CASE WHEN status = 'POSTED' THEN hpp_total ELSE 0 END), 0)::numeric(26, 2)::text AS total_hpp
                    FROM sales_enriched
                    GROUP BY transaction_date
                    ORDER BY transaction_date DESC
                    LIMIT 366
                 ),
                 date_agg AS (
                    SELECT transaction_date, posted_transactions, void_transactions, total_revenue, total_hpp
                    FROM recent_dates
                    ORDER BY raw_date ASC
                 )
                 SELECT (SELECT row_to_json(s) FROM summary_agg s) AS summary,
                        COALESCE((SELECT json_agg(c) FROM channel_agg c), '[]'::json) AS by_channel,
                        COALESCE((SELECT json_agg(p) FROM payment_agg p), '[]'::json) AS by_payment_method,
                        COALESCE((SELECT json_agg(b) FROM branch_agg b), '[]'::json) AS by_branch,
                        COALESCE((SELECT json_agg(ep) FROM period_agg ep), '[]'::json) AS by_event_period,
                        COALESCE((SELECT json_agg(d) FROM date_agg d), '[]'::json) AS by_date`,
                params
            );

            const summaryRow = breakdownAggRow?.summary || null;
            const channelRows = Array.isArray(breakdownAggRow?.by_channel) ? breakdownAggRow.by_channel : [];
            const paymentRows = Array.isArray(breakdownAggRow?.by_payment_method)
                ? breakdownAggRow.by_payment_method
                : [];
            const branchRows = Array.isArray(breakdownAggRow?.by_branch) ? breakdownAggRow.by_branch : [];
            const periodRows = Array.isArray(breakdownAggRow?.by_event_period)
                ? breakdownAggRow.by_event_period
                : [];
            const dateRows = Array.isArray(breakdownAggRow?.by_date) ? breakdownAggRow.by_date : [];

            const paymentMap = new Map(
                paymentRows.map((row) => [row.payment_method, formatSalesMetricRow(row)])
            );
            const byPaymentMethod = PAYMENT_METHODS.map((method) => ({
                payment_method: method,
                ...stripInternalCents(paymentMap.get(method) || formatSalesMetricRow(null)),
            }));

            const partnerMap = new Map();
            for (const row of branchRows) {
                const bMetric = formatSalesMetricRow(row);
                let partnerEntry = partnerMap.get(row.partner_id);
                if (!partnerEntry) {
                    partnerEntry = {
                        partner_id: row.partner_id,
                        partner_name: row.partner_name,
                        posted_transactions: 0,
                        void_transactions: 0,
                        _revenueCents: 0n,
                        _hppCents: 0n,
                        branches: [],
                    };
                    partnerMap.set(row.partner_id, partnerEntry);
                }
                partnerEntry.posted_transactions += bMetric.posted_transactions;
                partnerEntry.void_transactions += bMetric.void_transactions;
                partnerEntry._revenueCents += bMetric._revenueCents;
                partnerEntry._hppCents += bMetric._hppCents;
                partnerEntry.branches.push({
                    branch_id: row.branch_id,
                    branch_name: row.branch_name,
                    branch_code: row.branch_code ?? null,
                    city: row.branch_city ?? null,
                    ...stripInternalCents(bMetric),
                });
            }

            const byConsignmentPartner = Array.from(partnerMap.values())
                .map((p) => {
                    const gpCents = p._revenueCents - p._hppCents;
                    return {
                        partner_id: p.partner_id,
                        partner_name: p.partner_name,
                        posted_transactions: p.posted_transactions,
                        void_transactions: p.void_transactions,
                        total_revenue: centsToMoney(p._revenueCents),
                        total_hpp: centsToMoney(p._hppCents),
                        gross_profit: signedCentsToMoney(gpCents),
                        gross_margin_pct: calculatePercent(gpCents, p._revenueCents),
                        branches: p.branches,
                        _revenueCents: p._revenueCents,
                    };
                })
                .sort((a, b) => {
                    if (b._revenueCents > a._revenueCents) return 1;
                    if (b._revenueCents < a._revenueCents) return -1;
                    return a.partner_name.localeCompare(b.partner_name);
                })
                .map(stripInternalCents);

            return {
                filters: serializeFilters(filters, { payment_method: filters.paymentMethod }),
                summary: stripInternalCents(formatSalesMetricRow(summaryRow)),
                by_channel: channelRows.map((row) => ({
                    channel_id: row.channel_id,
                    channel_name: row.channel_name,
                    channel_kind: row.channel_kind,
                    ...stripInternalCents(formatSalesMetricRow(row)),
                })),
                by_payment_method: byPaymentMethod,
                by_consignment_partner: byConsignmentPartner,
                by_event_period: periodRows.map((row) => ({
                    event_id: row.event_id,
                    event_name: row.event_name,
                    period_id: row.period_id,
                    period_location: row.period_location,
                    starts_at: row.starts_at,
                    ends_at: row.ends_at,
                    ...stripInternalCents(formatSalesMetricRow(row)),
                })),
                by_date: dateRows.map((row) => ({
                    transaction_date: row.transaction_date,
                    ...stripInternalCents(formatSalesMetricRow(row)),
                })),
            };
        });
    }

    async function getProductSales(rawFilters = {}) {
        const filters = normalizeScopeFilters(rawFilters);
        const productId = rawFilters.productId
            ? normalizeUuid(rawFilters.productId)
            : rawFilters.product_id
              ? normalizeUuid(rawFilters.product_id)
              : null;
        const categoryId = rawFilters.categoryId
            ? normalizeUuid(rawFilters.categoryId)
            : rawFilters.category_id
              ? normalizeUuid(rawFilters.category_id)
              : null;
        const snackboxId = rawFilters.snackboxId
            ? normalizeUuid(rawFilters.snackboxId)
            : rawFilters.snackbox_id
              ? normalizeUuid(rawFilters.snackbox_id)
              : null;
        const page = Number(rawFilters.page) || 1;
        const limit = Number(rawFilters.limit) || 50;
        const { orderClause } = resolveWhitelistedSort({
            sortBy: rawFilters.sortBy ?? rawFilters.sort_by,
            sortOrder: rawFilters.sortOrder ?? rawFilters.sort_order,
            allowedColumns: PRODUCT_SALES_SORT_COLUMNS,
            defaultSortBy: 'total_units_sold',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'product_id ASC',
        });

        const { whereSql: postedSalesWhereSql, params: baseParams } = buildSalesWhereClause(filters, {
            postedOnly: true,
        });

        const params = [...baseParams];
        let snackboxSqlCondition = '';
        if (snackboxId) {
            params.push(snackboxId);
            snackboxSqlCondition = `AND si.snackbox_id = $${params.length}`;
        }

        const productConditions = [`(sa.product_id IS NOT NULL OR ca.product_id IS NOT NULL)`];
        if (productId) {
            params.push(productId);
            productConditions.push(`p.id = $${params.length}`);
        }
        if (categoryId) {
            params.push(categoryId);
            productConditions.push(`p.product_category_id = $${params.length}`);
        }
        const productWhereSql = `WHERE ${productConditions.join(' AND ')}`;

        const ctesSql = `
            filtered_sales AS (
                SELECT s.id
                FROM public.sales s
                JOIN public.sales_channels sc ON sc.id = s.channel_id
                LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                ${postedSalesWhereSql}
            ),
            standalone_agg AS (
                SELECT si.product_id,
                       COALESCE(SUM(si.quantity), 0)::bigint AS standalone_units_sold,
                       COALESCE(SUM(si.subtotal), 0)::numeric(26, 2) AS standalone_revenue,
                       COALESCE(SUM(si.hpp_total), 0)::numeric(26, 2) AS standalone_hpp
                FROM public.sale_items si
                JOIN filtered_sales fs ON fs.id = si.sale_id
                WHERE si.product_id IS NOT NULL
                  ${snackboxId ? 'AND FALSE' : ''}
                GROUP BY si.product_id
            ),
            component_agg AS (
                SELECT sic.product_id,
                       COALESCE(SUM(si.quantity::bigint * sic.quantity_per_package::bigint), 0)::bigint AS package_component_units_sold,
                       COALESCE(SUM((si.quantity::bigint * sic.quantity_per_package::bigint) * sic.unit_hpp), 0)::numeric(26, 2) AS package_component_hpp
                FROM public.sale_items si
                JOIN filtered_sales fs ON fs.id = si.sale_id
                JOIN public.sale_item_components sic ON sic.sale_item_id = si.id
                WHERE si.snackbox_id IS NOT NULL
                  ${snackboxSqlCondition}
                GROUP BY sic.product_id
            ),
            combined_products AS (
                SELECT p.id AS product_id,
                       p.name AS product_name,
                       p.product_category_id AS category_id,
                       pc.name AS category_name,
                       p.can_sell_individually,
                       COALESCE(sa.standalone_units_sold, 0)::bigint AS standalone_units_sold,
                       COALESCE(ca.package_component_units_sold, 0)::bigint AS package_component_units_sold,
                       (COALESCE(sa.standalone_units_sold, 0) + COALESCE(ca.package_component_units_sold, 0))::bigint AS total_units_sold,
                       COALESCE(sa.standalone_revenue, 0)::numeric(26, 2) AS standalone_revenue,
                       COALESCE(sa.standalone_hpp, 0)::numeric(26, 2) AS standalone_hpp,
                       COALESCE(ca.package_component_hpp, 0)::numeric(26, 2) AS package_component_hpp
                FROM public.products p
                LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                LEFT JOIN standalone_agg sa ON sa.product_id = p.id
                LEFT JOIN component_agg ca ON ca.product_id = p.id
                ${productWhereSql}
            )
        `;

        return runReadOnlySnapshot(async (client) => {
            const {
                rows: [countRow],
            } = await client.query(
                `WITH ${ctesSql}
                 SELECT COUNT(*)::int AS total
                 FROM combined_products`,
                params
            );
            const total = countRow?.total || 0;
            const offset = (page - 1) * limit;

            const pagedParams = [...params, limit, offset];
            const { rows: productRows } = await client.query(
                `WITH ${ctesSql}
                 SELECT product_id,
                        product_name,
                        category_id,
                        category_name,
                        can_sell_individually,
                        standalone_units_sold,
                        package_component_units_sold,
                        total_units_sold,
                        standalone_revenue,
                        standalone_hpp,
                        package_component_hpp
                 FROM combined_products
                 ORDER BY ${orderClause}
                 LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`,
                pagedParams
            );

            const combinedParams = [...baseParams];
            const sbListConditions = [`si.snackbox_id IS NOT NULL`];
            let sbExtraSql = '';
            if (snackboxId) {
                combinedParams.push(snackboxId);
                sbExtraSql = `AND si.snackbox_id = $${combinedParams.length}`;
                sbListConditions.push(`si.snackbox_id = $${combinedParams.length}`);
            }
            if (productId || categoryId) {
                const compFilters = [];
                if (productId) {
                    combinedParams.push(productId);
                    compFilters.push(`sic.product_id = $${combinedParams.length}`);
                }
                if (categoryId) {
                    combinedParams.push(categoryId);
                    compFilters.push(`p.product_category_id = $${combinedParams.length}`);
                }
                sbListConditions.push(`EXISTS (
                    SELECT 1
                    FROM public.sale_item_components sic
                    JOIN public.products p ON p.id = sic.product_id
                    WHERE sic.sale_item_id = si.id
                      AND ${compFilters.join(' AND ')}
                )`);
            }
            const {
                rows: [sbReconcileAggRow],
            } = await client.query(
                `WITH filtered_sales AS MATERIALIZED (
                    SELECT s.id
                    FROM public.sales s
                    JOIN public.sales_channels sc ON sc.id = s.channel_id
                    LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                    LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                    ${postedSalesWhereSql}
                 ),
                 snackbox_agg AS (
                    SELECT si.snackbox_id,
                           sb.name AS snackbox_name,
                           COALESCE(SUM(si.quantity), 0)::bigint AS packages_sold,
                           COALESCE(SUM(si.subtotal), 0)::numeric(26, 2)::text AS total_revenue,
                           COALESCE(SUM(si.hpp_total), 0)::numeric(26, 2)::text AS total_hpp,
                           COALESCE(SUM(si.quantity::bigint * si.packaging_cost_per_package), 0)::numeric(26, 2)::text AS total_packaging_cost
                    FROM public.sale_items si
                    JOIN filtered_sales fs ON fs.id = si.sale_id
                    JOIN public.snackboxes sb ON sb.id = si.snackbox_id
                    WHERE ${sbListConditions.join(' AND ')}
                    GROUP BY si.snackbox_id, sb.name
                    ORDER BY SUM(si.subtotal) DESC, sb.name ASC
                    LIMIT 200
                 ),
                 component_totals AS (
                    SELECT COALESCE(SUM(si.quantity::bigint * sic.quantity_per_package::bigint), 0)::bigint AS component_units_total,
                           COALESCE(SUM((si.quantity::bigint * sic.quantity_per_package::bigint) * sic.unit_hpp), 0)::numeric(26, 2)::text AS component_hpp_informational
                    FROM public.sale_items si
                    JOIN filtered_sales fs ON fs.id = si.sale_id
                    JOIN public.sale_item_components sic ON sic.sale_item_id = si.id
                    WHERE si.snackbox_id IS NOT NULL
                      ${sbExtraSql}
                 ),
                 reconcile_agg AS (
                    SELECT COALESCE(SUM(si.subtotal) FILTER (WHERE si.product_id IS NOT NULL ${snackboxId ? 'AND FALSE' : ''}), 0)::numeric(26, 2)::text AS total_standalone_revenue,
                           COALESCE(SUM(si.hpp_total) FILTER (WHERE si.product_id IS NOT NULL ${snackboxId ? 'AND FALSE' : ''}), 0)::numeric(26, 2)::text AS total_standalone_hpp,
                           COALESCE(SUM(si.subtotal) FILTER (WHERE si.snackbox_id IS NOT NULL ${sbExtraSql}), 0)::numeric(26, 2)::text AS total_snackbox_revenue,
                           COALESCE(SUM(si.hpp_total) FILTER (WHERE si.snackbox_id IS NOT NULL ${sbExtraSql}), 0)::numeric(26, 2)::text AS total_snackbox_hpp,
                           COALESCE(SUM(si.quantity) FILTER (WHERE si.product_id IS NOT NULL ${snackboxId ? 'AND FALSE' : ''}), 0)::bigint AS standalone_units_total,
                           (SELECT component_units_total FROM component_totals) AS component_units_total,
                           (SELECT component_hpp_informational FROM component_totals) AS component_hpp_informational
                    FROM public.sale_items si
                    JOIN filtered_sales fs ON fs.id = si.sale_id
                 )
                 SELECT COALESCE((SELECT json_agg(sb) FROM snackbox_agg sb), '[]'::json) AS snackboxes,
                        (SELECT row_to_json(r) FROM reconcile_agg r) AS reconciliation`,
                combinedParams
            );

            const snackboxRows = Array.isArray(sbReconcileAggRow?.snackboxes)
                ? sbReconcileAggRow.snackboxes
                : [];
            const reconcileRow = sbReconcileAggRow?.reconciliation || null;

            const standaloneRevCents = parseAggregateCents(
                reconcileRow?.total_standalone_revenue,
                'Total pendapatan produk satuan'
            );
            const standaloneHppCents = parseAggregateCents(
                reconcileRow?.total_standalone_hpp,
                'Total HPP produk satuan'
            );
            const snackboxRevCents = parseAggregateCents(
                reconcileRow?.total_snackbox_revenue,
                'Total pendapatan snackbox'
            );
            const snackboxHppCents = parseAggregateCents(
                reconcileRow?.total_snackbox_hpp,
                'Total HPP snackbox'
            );
            const componentHppInfoCents = parseAggregateCents(
                reconcileRow?.component_hpp_informational,
                'Total HPP komponen'
            );
            const hasProductSubFilter = Boolean(productId || categoryId);
            const productWarnings = hasProductSubFilter
                ? [
                      'Blok reconciliation merekonsiliasi total penjualan pada cakupan sales (omzet paket snackbox tidak dapat dipecah per produk/kategori); daftar products dan snackboxes disaring sesuai filter product_id/category_id.',
                  ]
                : [];

            return {
                filters: serializeFilters(filters, {
                    payment_method: filters.paymentMethod,
                    product_id: productId,
                    category_id: categoryId,
                    snackbox_id: snackboxId,
                }),
                reconciliation_scope: hasProductSubFilter ? 'SALES_SCOPE' : 'EXACT',
                warnings: productWarnings,
                reconciliation: {
                    total_standalone_revenue: centsToMoney(standaloneRevCents),
                    total_standalone_hpp: centsToMoney(standaloneHppCents),
                    total_snackbox_revenue: centsToMoney(snackboxRevCents),
                    total_snackbox_hpp: centsToMoney(snackboxHppCents),
                    combined_sales_revenue: centsToMoney(standaloneRevCents + snackboxRevCents),
                    combined_sales_hpp: centsToMoney(standaloneHppCents + snackboxHppCents),
                    standalone_units_total: Number(reconcileRow?.standalone_units_total) || 0,
                    component_units_total: Number(reconcileRow?.component_units_total) || 0,
                    component_hpp_informational: centsToMoney(componentHppInfoCents),
                },
                products: productRows.map((row) => {
                    const sRevCents = parseAggregateCents(row.standalone_revenue, 'Pendapatan produk');
                    const sHppCents = parseAggregateCents(row.standalone_hpp, 'HPP produk');
                    const compHppCents = parseAggregateCents(row.package_component_hpp, 'HPP komponen');
                    return {
                        product_id: row.product_id,
                        product_name: row.product_name,
                        category_id: row.category_id ?? null,
                        category_name: row.category_name ?? null,
                        can_sell_individually: Boolean(row.can_sell_individually),
                        standalone_units_sold: Number(row.standalone_units_sold) || 0,
                        package_component_units_sold: Number(row.package_component_units_sold) || 0,
                        total_units_sold: Number(row.total_units_sold) || 0,
                        standalone_revenue: centsToMoney(sRevCents),
                        standalone_hpp: centsToMoney(sHppCents),
                        standalone_gross_profit: signedCentsToMoney(sRevCents - sHppCents),
                        package_component_hpp_informational: centsToMoney(compHppCents),
                    };
                }),
                snackboxes: snackboxRows.map((row) => {
                    const revCents = parseAggregateCents(row.total_revenue, 'Pendapatan snackbox');
                    const hppCents = parseAggregateCents(row.total_hpp, 'HPP snackbox');
                    const packCents = parseAggregateCents(row.total_packaging_cost, 'Biaya kemasan');
                    const gpCents = revCents - hppCents;
                    return {
                        snackbox_id: row.snackbox_id,
                        snackbox_name: row.snackbox_name,
                        packages_sold: Number(row.packages_sold) || 0,
                        total_revenue: centsToMoney(revCents),
                        total_hpp: centsToMoney(hppCents),
                        total_packaging_cost: centsToMoney(packCents),
                        gross_profit: signedCentsToMoney(gpCents),
                        gross_margin_pct: calculatePercent(gpCents, revCents),
                    };
                }),
                pagination: buildPaginationMeta({ page, limit, total }),
            };
        });
    }

    async function getEventStockUtilization(rawFilters = {}) {
        const fromDate = rawFilters.fromDate ?? rawFilters.from_date ?? null;
        const toDate = rawFilters.toDate ?? rawFilters.to_date ?? null;
        const eventId = rawFilters.eventId
            ? normalizeUuid(rawFilters.eventId)
            : rawFilters.event_id
              ? normalizeUuid(rawFilters.event_id)
              : null;
        const periodId = rawFilters.periodId
            ? normalizeUuid(rawFilters.periodId)
            : rawFilters.period_id
              ? normalizeUuid(rawFilters.period_id)
              : null;
        const productId = rawFilters.productId
            ? normalizeUuid(rawFilters.productId)
            : rawFilters.product_id
              ? normalizeUuid(rawFilters.product_id)
              : null;
        const categoryId = rawFilters.categoryId
            ? normalizeUuid(rawFilters.categoryId)
            : rawFilters.category_id
              ? normalizeUuid(rawFilters.category_id)
              : null;

        const page = Number(rawFilters.page) || 1;
        const limit = Number(rawFilters.limit) || 50;
        const { orderClause } = resolveWhitelistedSort({
            sortBy: rawFilters.sortBy ?? rawFilters.sort_by,
            sortOrder: rawFilters.sortOrder ?? rawFilters.sort_order,
            allowedColumns: STOCK_UTILIZATION_SORT_COLUMNS,
            defaultSortBy: 'stock_date',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'daily_stock_id ASC',
        });

        const conditions = [];
        const params = [];
        if (fromDate) {
            params.push(fromDate);
            conditions.push(`eds.stock_date >= $${params.length}::date`);
        }
        if (toDate) {
            params.push(toDate);
            conditions.push(`eds.stock_date <= $${params.length}::date`);
        }
        if (eventId) {
            params.push(eventId);
            conditions.push(`ep.event_id = $${params.length}`);
        }
        if (periodId) {
            params.push(periodId);
            conditions.push(`eds.period_id = $${params.length}`);
        }
        if (productId) {
            params.push(productId);
            conditions.push(`eds.product_id = $${params.length}`);
        }
        if (categoryId) {
            params.push(categoryId);
            conditions.push(`p.product_category_id = $${params.length}`);
        }
        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const ctesSql = `
            filtered_stocks AS (
                SELECT eds.id AS daily_stock_id,
                       ep.event_id,
                       ev.name AS event_name,
                       eds.period_id,
                       ep.location AS period_location,
                       eds.stock_date,
                       eds.product_id,
                       p.name AS product_name,
                       p.product_category_id AS category_id,
                       pc.name AS category_name,
                       eds.initial_stock,
                       eds.real_time_stock
                FROM public.event_daily_stocks eds
                JOIN public.event_periods ep ON ep.id = eds.period_id
                JOIN public.events ev ON ev.id = ep.event_id
                JOIN public.products p ON p.id = eds.product_id
                LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                ${whereSql}
            ),
            delivery_agg AS (
                SELECT sdi.daily_stock_id,
                       COALESCE(SUM(sdi.quantity), 0)::bigint AS dispatched_quantity,
                       COALESCE(SUM(sdi.quantity) FILTER (WHERE sdi.status = 'RECEIVED'), 0)::bigint AS received_stock,
                       COALESCE(SUM(sdi.quantity) FILTER (WHERE sdi.status = 'IN_TRANSIT'), 0)::bigint AS in_transit_quantity,
                       COALESCE(SUM(sdi.quantity) FILTER (WHERE sdi.status = 'NEEDS_REVIEW'), 0)::bigint AS needs_review_quantity,
                       COALESCE(SUM(sdi.quantity) FILTER (WHERE sdi.status = 'CANCELLED'), 0)::bigint AS cancelled_quantity
                FROM public.stock_delivery_items sdi
                JOIN filtered_stocks fs ON fs.daily_stock_id = sdi.daily_stock_id
                GROUP BY sdi.daily_stock_id
            ),
            sales_agg AS (
                SELECT s.period_id,
                       s.transaction_date,
                       si.product_id,
                       COALESCE(SUM(si.quantity), 0)::bigint AS sold_quantity,
                       COALESCE(SUM(si.subtotal), 0)::numeric(26, 2) AS sales_revenue,
                       COALESCE(SUM(si.hpp_total), 0)::numeric(26, 2) AS sales_hpp
                FROM public.sales s
                JOIN public.sale_items si ON si.sale_id = s.id
                WHERE s.status = 'POSTED'
                  AND s.period_id IS NOT NULL
                  AND si.product_id IS NOT NULL
                  AND EXISTS (
                      SELECT 1
                      FROM filtered_stocks fs
                      WHERE fs.period_id = s.period_id
                        AND fs.stock_date = s.transaction_date
                        AND fs.product_id = si.product_id
                  )
                GROUP BY s.period_id, s.transaction_date, si.product_id
            ),
            history_agg AS (
                SELECT sh.daily_stock_id,
                       COALESCE(SUM(sh.available_after - sh.available_before), 0)::bigint AS manual_adjustment_available
                FROM public.stock_history sh
                JOIN filtered_stocks fs ON fs.daily_stock_id = sh.daily_stock_id
                WHERE sh.action = 'STOCK_CORRECTION'
                GROUP BY sh.daily_stock_id
            ),
            joined_stocks AS MATERIALIZED (
                SELECT fs.daily_stock_id,
                       fs.event_id,
                       fs.event_name,
                       fs.period_id,
                       fs.period_location,
                       to_char(fs.stock_date, 'YYYY-MM-DD') AS stock_date,
                       fs.product_id,
                       fs.product_name,
                       fs.category_id,
                       fs.category_name,
                       fs.initial_stock::bigint AS allocated_stock,
                       COALESCE(da.dispatched_quantity, 0)::bigint AS dispatched_quantity,
                       COALESCE(da.received_stock, 0)::bigint AS received_stock,
                       COALESCE(da.in_transit_quantity, 0)::bigint AS in_transit_quantity,
                       COALESCE(da.needs_review_quantity, 0)::bigint AS needs_review_quantity,
                       COALESCE(da.cancelled_quantity, 0)::bigint AS cancelled_quantity,
                       COALESCE(sa.sold_quantity, 0)::bigint AS sold_quantity,
                       COALESCE(ha.manual_adjustment_available, 0)::bigint AS manual_adjustment_available,
                       fs.real_time_stock::bigint AS remaining_stock,
                       COALESCE(sa.sales_revenue, 0)::numeric(26, 2) AS sales_revenue,
                       COALESCE(sa.sales_hpp, 0)::numeric(26, 2) AS sales_hpp
                FROM filtered_stocks fs
                LEFT JOIN delivery_agg da ON da.daily_stock_id = fs.daily_stock_id
                LEFT JOIN sales_agg sa
                  ON sa.period_id = fs.period_id
                 AND sa.transaction_date = fs.stock_date
                 AND sa.product_id = fs.product_id
                LEFT JOIN history_agg ha ON ha.daily_stock_id = fs.daily_stock_id
            )
        `;

        return runReadOnlySnapshot(async (client) => {
            const offset = (page - 1) * limit;
            const pagedParams = [...params, limit, offset];

            const {
                rows: [resRow],
            } = await client.query(
                `WITH ${ctesSql},
                 summary_agg AS (
                     SELECT COUNT(*)::int AS total_records,
                            COALESCE(SUM(allocated_stock), 0)::bigint AS total_allocated_stock,
                            COALESCE(SUM(dispatched_quantity), 0)::bigint AS total_dispatched_quantity,
                            COALESCE(SUM(received_stock), 0)::bigint AS total_received_stock,
                            COALESCE(SUM(in_transit_quantity), 0)::bigint AS total_in_transit_quantity,
                            COALESCE(SUM(needs_review_quantity), 0)::bigint AS total_needs_review_quantity,
                            COALESCE(SUM(cancelled_quantity), 0)::bigint AS total_cancelled_quantity,
                            COALESCE(SUM(sold_quantity), 0)::bigint AS total_sold_quantity,
                            COALESCE(SUM(manual_adjustment_available), 0)::bigint AS total_manual_adjustment_available,
                            COALESCE(SUM(remaining_stock), 0)::bigint AS total_remaining_stock,
                            COALESCE(SUM(sales_revenue), 0)::numeric(26, 2)::text AS total_sales_revenue,
                            COALESCE(SUM(sales_hpp), 0)::numeric(26, 2)::text AS total_sales_hpp
                     FROM joined_stocks
                 ),
                 paged_items AS (
                     SELECT daily_stock_id,
                            event_id,
                            event_name,
                            period_id,
                            period_location,
                            stock_date,
                            product_id,
                            product_name,
                            category_id,
                            category_name,
                            allocated_stock,
                            dispatched_quantity,
                            received_stock,
                            in_transit_quantity,
                            needs_review_quantity,
                            cancelled_quantity,
                            sold_quantity,
                            manual_adjustment_available,
                            remaining_stock,
                            sales_revenue::numeric(26, 2)::text AS sales_revenue,
                            sales_hpp::numeric(26, 2)::text AS sales_hpp
                     FROM joined_stocks
                     ORDER BY ${orderClause}
                     LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}
                 )
                 SELECT (SELECT row_to_json(s) FROM summary_agg s) AS summary_row,
                        COALESCE((SELECT json_agg(p) FROM paged_items p), '[]'::json) AS items_json`,
                pagedParams
            );

            const sumRow = resRow?.summary_row || null;
            const total = sumRow?.total_records || 0;
            const itemRows = Array.isArray(resRow?.items_json) ? resRow.items_json : [];

            const totalAllocated = BigInt(sumRow?.total_allocated_stock || 0);
            const totalReceived = BigInt(sumRow?.total_received_stock || 0);
            const totalSold = BigInt(sumRow?.total_sold_quantity || 0);
            const totalRevCents = parseAggregateCents(sumRow?.total_sales_revenue, 'Total omzet event');
            const totalHppCents = parseAggregateCents(sumRow?.total_sales_hpp, 'Total HPP event');
            const totalGpCents = totalRevCents - totalHppCents;

            return {
                filters: {
                    from_date: fromDate,
                    to_date: toDate,
                    event_id: eventId,
                    period_id: periodId,
                    product_id: productId,
                    category_id: categoryId,
                },
                summary: {
                    total_records: total,
                    total_allocated_stock: Number(totalAllocated),
                    total_dispatched_quantity: Number(sumRow?.total_dispatched_quantity || 0),
                    total_received_stock: Number(totalReceived),
                    total_in_transit_quantity: Number(sumRow?.total_in_transit_quantity || 0),
                    total_needs_review_quantity: Number(sumRow?.total_needs_review_quantity || 0),
                    total_cancelled_quantity: Number(sumRow?.total_cancelled_quantity || 0),
                    total_sold_quantity: Number(totalSold),
                    total_manual_adjustment_available: Number(sumRow?.total_manual_adjustment_available || 0),
                    total_remaining_stock: Number(sumRow?.total_remaining_stock || 0),
                    receipt_rate_pct: calculatePercent(totalReceived, totalAllocated),
                    sell_through_pct: calculatePercent(totalSold, totalReceived),
                    allocation_utilization_pct: calculatePercent(totalSold, totalAllocated),
                    total_sales_revenue: centsToMoney(totalRevCents),
                    total_sales_hpp: centsToMoney(totalHppCents),
                    total_gross_profit: signedCentsToMoney(totalGpCents),
                },
                items: itemRows.map((row) => {
                    const allocated = BigInt(row.allocated_stock || 0);
                    const received = BigInt(row.received_stock || 0);
                    const sold = BigInt(row.sold_quantity || 0);
                    const revCents = parseAggregateCents(row.sales_revenue, 'Omzet stok event');
                    const hppCents = parseAggregateCents(row.sales_hpp, 'HPP stok event');
                    return {
                        daily_stock_id: row.daily_stock_id,
                        event_id: row.event_id,
                        event_name: row.event_name,
                        period_id: row.period_id,
                        period_location: row.period_location,
                        stock_date: row.stock_date,
                        product_id: row.product_id,
                        product_name: row.product_name,
                        category_id: row.category_id ?? null,
                        category_name: row.category_name ?? null,
                        allocated_stock: Number(allocated),
                        dispatched_quantity: Number(row.dispatched_quantity || 0),
                        received_stock: Number(received),
                        in_transit_quantity: Number(row.in_transit_quantity || 0),
                        needs_review_quantity: Number(row.needs_review_quantity || 0),
                        cancelled_quantity: Number(row.cancelled_quantity || 0),
                        sold_quantity: Number(sold),
                        manual_adjustment_available: Number(row.manual_adjustment_available || 0),
                        remaining_stock: Number(row.remaining_stock || 0),
                        receipt_rate_pct: calculatePercent(received, allocated),
                        sell_through_pct: calculatePercent(sold, received),
                        allocation_utilization_pct: calculatePercent(sold, allocated),
                        sales_revenue: centsToMoney(revCents),
                        sales_hpp: centsToMoney(hppCents),
                        gross_profit: signedCentsToMoney(revCents - hppCents),
                    };
                }),
                pagination: buildPaginationMeta({ page, limit, total }),
            };
        });
    }

    return {
        getFinancialSummary,
        getSalesBreakdown,
        getProductSales,
        getEventStockUtilization,
    };
}

module.exports = {
    createReportService,
    calculatePercent,
    parseAggregateCents,
    determineExpenseScope,
};
