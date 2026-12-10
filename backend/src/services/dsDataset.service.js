const defaultDb = require('../config/db');
const { normalizeUuid, buildPaginationMeta } = require('../utils/query.util');
const {
    MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    moneyToCents,
    signedCentsToMoney,
} = require('../utils/money.util');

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

function formatMoneyFromDb(value, label = 'Nominal') {
    if (value === null || value === undefined) {
        return '0.00';
    }
    const raw = String(value).trim();
    const isNegative = raw.startsWith('-');
    const unsigned = isNegative ? raw.slice(1) : raw;
    const cents = moneyToCents(unsigned, label, {
        maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    });
    return signedCentsToMoney(isNegative ? -cents : cents);
}

function parseBoolFlag(raw, defaultValue) {
    if (raw === undefined || raw === null || raw === '') return defaultValue;
    if (typeof raw === 'boolean') return raw;
    return String(raw).toLowerCase() === 'true';
}

function createDsDatasetService({ db = defaultDb } = {}) {
    async function runReadOnlySnapshot(fn) {
        const pool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await pool.connect();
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

    async function getSalesItemsDataset(rawFilters = {}) {
        const filters = {
            fromDate: rawFilters.fromDate ?? rawFilters.from_date ?? null,
            toDate: rawFilters.toDate ?? rawFilters.to_date ?? null,
            channelId: rawFilters.channelId
                ? normalizeUuid(rawFilters.channelId)
                : rawFilters.channel_id
                  ? normalizeUuid(rawFilters.channel_id)
                  : null,
            channelKind: rawFilters.channelKind ?? rawFilters.channel_kind ?? null,
            partnerId: rawFilters.partnerId
                ? normalizeUuid(rawFilters.partnerId)
                : rawFilters.partner_id
                  ? normalizeUuid(rawFilters.partner_id)
                  : null,
            branchId: rawFilters.branchId
                ? normalizeUuid(rawFilters.branchId)
                : rawFilters.branch_id
                  ? normalizeUuid(rawFilters.branch_id)
                  : null,
            eventId: rawFilters.eventId
                ? normalizeUuid(rawFilters.eventId)
                : rawFilters.event_id
                  ? normalizeUuid(rawFilters.event_id)
                  : null,
            periodId: rawFilters.periodId
                ? normalizeUuid(rawFilters.periodId)
                : rawFilters.period_id
                  ? normalizeUuid(rawFilters.period_id)
                  : null,
            productId: rawFilters.productId
                ? normalizeUuid(rawFilters.productId)
                : rawFilters.product_id
                  ? normalizeUuid(rawFilters.product_id)
                  : null,
            snackboxId: rawFilters.snackboxId
                ? normalizeUuid(rawFilters.snackboxId)
                : rawFilters.snackbox_id
                  ? normalizeUuid(rawFilters.snackbox_id)
                  : null,
            paymentMethod: rawFilters.paymentMethod ?? rawFilters.payment_method ?? null,
            lineType: rawFilters.lineType ?? rawFilters.line_type ?? null,
            includeVoid: parseBoolFlag(rawFilters.includeVoid ?? rawFilters.include_void, false),
            page: Number(rawFilters.page) || 1,
            limit: Number(rawFilters.limit) || 100,
        };

        const saleConditions = [];
        const params = [];

        if (!filters.includeVoid) {
            saleConditions.push(`s.status = 'POSTED'`);
        }
        if (filters.fromDate) {
            params.push(filters.fromDate);
            saleConditions.push(`s.transaction_date >= $${params.length}::date`);
        }
        if (filters.toDate) {
            params.push(filters.toDate);
            saleConditions.push(`s.transaction_date <= $${params.length}::date`);
        }
        if (filters.channelId) {
            params.push(filters.channelId);
            saleConditions.push(`s.channel_id = $${params.length}`);
        }
        if (filters.channelKind) {
            params.push(filters.channelKind);
            saleConditions.push(`sc.channel_kind = $${params.length}::public.channel_kind`);
        }
        if (filters.partnerId) {
            params.push(filters.partnerId);
            saleConditions.push(`br.partner_id = $${params.length}`);
        }
        if (filters.branchId) {
            params.push(filters.branchId);
            saleConditions.push(`s.branch_id = $${params.length}`);
        }
        if (filters.eventId) {
            params.push(filters.eventId);
            saleConditions.push(`ep.event_id = $${params.length}`);
        }
        if (filters.periodId) {
            params.push(filters.periodId);
            saleConditions.push(`s.period_id = $${params.length}`);
        }
        if (filters.paymentMethod) {
            params.push(filters.paymentMethod);
            saleConditions.push(`s.payment_method = $${params.length}::public.payment_method`);
        }

        const saleWhereSql =
            saleConditions.length > 0 ? `WHERE ${saleConditions.join(' AND ')}` : '';

        const outerConditions = [];
        if (filters.productId) {
            params.push(filters.productId);
            outerConditions.push(`ul.product_id = $${params.length}`);
        }
        if (filters.snackboxId) {
            params.push(filters.snackboxId);
            outerConditions.push(`ul.snackbox_id = $${params.length}`);
        }
        if (filters.lineType) {
            params.push(filters.lineType);
            outerConditions.push(`ul.line_type = $${params.length}`);
        }
        const outerWhereSql =
            outerConditions.length > 0 ? `WHERE ${outerConditions.join(' AND ')}` : '';

        const ctesSql = `
            filtered_sales AS (
                SELECT s.id AS sale_id,
                       to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                       s.transaction_at,
                       s.timing_basis,
                       s.entry_mode,
                       s.status AS sale_status,
                       s.payment_method,
                       s.total_amount AS sale_total_amount,
                       s.channel_id,
                       sc.name AS channel_name,
                       sc.channel_kind,
                       br.partner_id,
                       cp.name AS partner_name,
                       s.branch_id,
                       br.name AS branch_name,
                       br.branch_code,
                       br.city AS branch_city,
                       ep.event_id,
                       ev.name AS event_name,
                       s.period_id,
                       ep.location AS period_location
                FROM public.sales s
                JOIN public.sales_channels sc ON sc.id = s.channel_id
                LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                LEFT JOIN public.consignment_partners cp ON cp.id = br.partner_id
                LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                LEFT JOIN public.events ev ON ev.id = ep.event_id
                ${saleWhereSql}
            ),
            unified_lines AS (
                SELECT fs.sale_id,
                       si.id AS sale_item_id,
                       si.id AS line_id,
                       'PRODUCT'::text AS line_type,
                       1 AS line_rank,
                       fs.transaction_date,
                       fs.transaction_at,
                       fs.timing_basis,
                       fs.entry_mode,
                       fs.sale_status,
                       fs.payment_method,
                       fs.sale_total_amount,
                       fs.channel_id,
                       fs.channel_name,
                       fs.channel_kind,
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
                       si.product_id,
                       p.product_code,
                       p.name AS product_name,
                       p.product_category_id AS category_id,
                       pc.name AS category_name,
                       NULL::uuid AS snackbox_id,
                       NULL::text AS snackbox_name,
                       si.quantity::bigint AS quantity,
                       NULL::integer AS quantity_per_package,
                       si.unit_price,
                       si.unit_hpp,
                       0.00::numeric(15, 2) AS packaging_cost_per_package,
                       si.subtotal AS revenue,
                       si.hpp_total,
                       0.00::numeric(18, 2) AS component_hpp_reference,
                       si.hpp_basis,
                       si.composition_basis
                FROM filtered_sales fs
                JOIN public.sale_items si ON si.sale_id = fs.sale_id
                JOIN public.products p ON p.id = si.product_id
                LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                WHERE si.product_id IS NOT NULL

                UNION ALL

                SELECT fs.sale_id,
                       si.id AS sale_item_id,
                       si.id AS line_id,
                       'SNACKBOX'::text AS line_type,
                       2 AS line_rank,
                       fs.transaction_date,
                       fs.transaction_at,
                       fs.timing_basis,
                       fs.entry_mode,
                       fs.sale_status,
                       fs.payment_method,
                       fs.sale_total_amount,
                       fs.channel_id,
                       fs.channel_name,
                       fs.channel_kind,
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
                       NULL::uuid AS product_id,
                       NULL::text AS product_code,
                       NULL::text AS product_name,
                       NULL::uuid AS category_id,
                       NULL::text AS category_name,
                       si.snackbox_id,
                       sb.name AS snackbox_name,
                       si.quantity::bigint AS quantity,
                       NULL::integer AS quantity_per_package,
                       si.unit_price,
                       si.unit_hpp,
                       si.packaging_cost_per_package,
                       si.subtotal AS revenue,
                       si.hpp_total,
                       0.00::numeric(18, 2) AS component_hpp_reference,
                       si.hpp_basis,
                       si.composition_basis
                FROM filtered_sales fs
                JOIN public.sale_items si ON si.sale_id = fs.sale_id
                JOIN public.snackboxes sb ON sb.id = si.snackbox_id
                WHERE si.snackbox_id IS NOT NULL

                UNION ALL

                SELECT fs.sale_id,
                       si.id AS sale_item_id,
                       sic.id AS line_id,
                       'PACKAGE_COMPONENT'::text AS line_type,
                       3 AS line_rank,
                       fs.transaction_date,
                       fs.transaction_at,
                       fs.timing_basis,
                       fs.entry_mode,
                       fs.sale_status,
                       fs.payment_method,
                       fs.sale_total_amount,
                       fs.channel_id,
                       fs.channel_name,
                       fs.channel_kind,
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
                       sic.product_id,
                       cp_prod.product_code,
                       cp_prod.name AS product_name,
                       cp_prod.product_category_id AS category_id,
                       cp_cat.name AS category_name,
                       si.snackbox_id,
                       sb.name AS snackbox_name,
                       (si.quantity::bigint * sic.quantity_per_package::bigint) AS quantity,
                       sic.quantity_per_package,
                       0.00::numeric(15, 2) AS unit_price,
                       sic.unit_hpp,
                       0.00::numeric(15, 2) AS packaging_cost_per_package,
                       0.00::numeric(18, 2) AS revenue,
                       0.00::numeric(18, 2) AS hpp_total,
                       ((si.quantity::bigint * sic.quantity_per_package::bigint) * sic.unit_hpp)::numeric(18, 2) AS component_hpp_reference,
                       sic.hpp_basis,
                       si.composition_basis
                FROM filtered_sales fs
                JOIN public.sale_items si ON si.sale_id = fs.sale_id
                JOIN public.snackboxes sb ON sb.id = si.snackbox_id
                JOIN public.sale_item_components sic ON sic.sale_item_id = si.id
                JOIN public.products cp_prod ON cp_prod.id = sic.product_id
                LEFT JOIN public.product_categories cp_cat ON cp_cat.id = cp_prod.product_category_id
                WHERE si.snackbox_id IS NOT NULL
            )
        `;

        return runReadOnlySnapshot(async (client) => {
            const {
                rows: [countRow],
            } = await client.query(
                `WITH ${ctesSql}
                 SELECT COUNT(*)::int AS total
                 FROM unified_lines ul
                 ${outerWhereSql}`,
                params
            );

            const total = countRow?.total || 0;
            const offset = (filters.page - 1) * filters.limit;
            const pagedParams = [...params, filters.limit, offset];

            const { rows } = await client.query(
                `WITH ${ctesSql}
                 SELECT ul.*
                 FROM unified_lines ul
                 ${outerWhereSql}
                 ORDER BY ul.transaction_date ASC,
                          ul.sale_id ASC,
                          ul.sale_item_id ASC,
                          ul.line_rank ASC,
                          ul.line_id ASC
                 LIMIT $${pagedParams.length - 1}
                 OFFSET $${pagedParams.length}`,
                pagedParams
            );

            const items = rows.map((row) => {
                const revenue = formatMoneyFromDb(row.revenue, 'Revenue item');
                const hppTotal = formatMoneyFromDb(row.hpp_total, 'HPP item');
                const revCents = moneyToCents(revenue, 'Revenue item', {
                    maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
                });
                const hppCents = moneyToCents(hppTotal, 'HPP item', {
                    maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
                });

                return {
                    sale_id: row.sale_id,
                    sale_item_id: row.sale_item_id,
                    line_id: row.line_id,
                    line_type: row.line_type,
                    transaction_date: row.transaction_date,
                    transaction_at: row.transaction_at,
                    timing_basis: row.timing_basis,
                    entry_mode: row.entry_mode,
                    sale_status: row.sale_status,
                    payment_method: row.payment_method,
                    sale_total_amount: formatMoneyFromDb(row.sale_total_amount, 'Total penjualan'),
                    channel_id: row.channel_id,
                    channel_name: row.channel_name,
                    channel_kind: row.channel_kind,
                    partner_id: row.partner_id,
                    partner_name: row.partner_name,
                    branch_id: row.branch_id,
                    branch_name: row.branch_name,
                    branch_code: row.branch_code,
                    branch_city: row.branch_city,
                    event_id: row.event_id,
                    event_name: row.event_name,
                    period_id: row.period_id,
                    period_location: row.period_location,
                    product_id: row.product_id,
                    product_code: row.product_code ?? null,
                    product_name: row.product_name,
                    category_id: row.category_id,
                    category_name: row.category_name,
                    snackbox_id: row.snackbox_id,
                    snackbox_name: row.snackbox_name,
                    quantity: Number(row.quantity),
                    quantity_per_package:
                        row.quantity_per_package === null ? null : Number(row.quantity_per_package),
                    unit_price: formatMoneyFromDb(row.unit_price, 'Harga satuan'),
                    unit_hpp: formatMoneyFromDb(row.unit_hpp, 'HPP satuan'),
                    packaging_cost_per_package: formatMoneyFromDb(
                        row.packaging_cost_per_package,
                        'Biaya kemasan'
                    ),
                    revenue,
                    hpp_total: hppTotal,
                    gross_profit: signedCentsToMoney(revCents - hppCents),
                    component_hpp_reference: formatMoneyFromDb(
                        row.component_hpp_reference,
                        'Referensi HPP komponen'
                    ),
                    hpp_basis: row.hpp_basis,
                    composition_basis: row.composition_basis,
                };
            });

            return {
                dataset: 'sales_items',
                dataset_meta: {
                    grain:
                        '1 row per standalone product sale item, snackbox package line, or expanded package component (PACKAGE_COMPONENT sets revenue=0.00 and hpp_total=0.00 to avoid double-counting)',
                    timezone: 'Asia/Jakarta',
                    currency: 'IDR',
                },
                filters: {
                    from_date: filters.fromDate,
                    to_date: filters.toDate,
                    channel_id: filters.channelId,
                    channel_kind: filters.channelKind,
                    partner_id: filters.partnerId,
                    branch_id: filters.branchId,
                    event_id: filters.eventId,
                    period_id: filters.periodId,
                    product_id: filters.productId,
                    snackbox_id: filters.snackboxId,
                    payment_method: filters.paymentMethod,
                    line_type: filters.lineType,
                    include_void: filters.includeVoid,
                },
                items,
                pagination: buildPaginationMeta({
                    page: filters.page,
                    limit: filters.limit,
                    total,
                }),
            };
        });
    }

    async function getDailyStocksDataset(rawFilters = {}) {
        const filters = {
            fromDate: rawFilters.fromDate ?? rawFilters.from_date ?? null,
            toDate: rawFilters.toDate ?? rawFilters.to_date ?? null,
            eventId: rawFilters.eventId
                ? normalizeUuid(rawFilters.eventId)
                : rawFilters.event_id
                  ? normalizeUuid(rawFilters.event_id)
                  : null,
            periodId: rawFilters.periodId
                ? normalizeUuid(rawFilters.periodId)
                : rawFilters.period_id
                  ? normalizeUuid(rawFilters.period_id)
                  : null,
            productId: rawFilters.productId
                ? normalizeUuid(rawFilters.productId)
                : rawFilters.product_id
                  ? normalizeUuid(rawFilters.product_id)
                  : null,
            categoryId: rawFilters.categoryId
                ? normalizeUuid(rawFilters.categoryId)
                : rawFilters.category_id
                  ? normalizeUuid(rawFilters.category_id)
                  : null,
            page: Number(rawFilters.page) || 1,
            limit: Number(rawFilters.limit) || 100,
        };

        const conditions = [];
        const params = [];

        if (filters.fromDate) {
            params.push(filters.fromDate);
            conditions.push(`eds.stock_date >= $${params.length}::date`);
        }
        if (filters.toDate) {
            params.push(filters.toDate);
            conditions.push(`eds.stock_date <= $${params.length}::date`);
        }
        if (filters.eventId) {
            params.push(filters.eventId);
            conditions.push(`ep.event_id = $${params.length}`);
        }
        if (filters.periodId) {
            params.push(filters.periodId);
            conditions.push(`eds.period_id = $${params.length}`);
        }
        if (filters.productId) {
            params.push(filters.productId);
            conditions.push(`eds.product_id = $${params.length}`);
        }
        if (filters.categoryId) {
            params.push(filters.categoryId);
            conditions.push(`p.product_category_id = $${params.length}`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const filteredStocksCte = `
            filtered_stocks AS (
                SELECT eds.id AS daily_stock_id,
                       ep.event_id,
                       ev.name AS event_name,
                       eds.period_id,
                       ep.location AS period_location,
                       eds.stock_date,
                       eds.product_id,
                       p.product_code,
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
            )
        `;

        const ctesSql = `
            ${filteredStocksCte},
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
            joined_stocks AS (
                SELECT fs.daily_stock_id,
                       fs.event_id,
                       fs.event_name,
                       fs.period_id,
                       fs.period_location,
                       to_char(fs.stock_date, 'YYYY-MM-DD') AS stock_date,
                       fs.product_id,
                       fs.product_code,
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
            const {
                rows: [countRow],
            } = await client.query(
                `WITH ${filteredStocksCte}
                 SELECT COUNT(*)::int AS total
                 FROM filtered_stocks`,
                params
            );

            const total = countRow?.total || 0;
            const offset = (filters.page - 1) * filters.limit;
            const pagedParams = [...params, filters.limit, offset];

            const { rows } = await client.query(
                `WITH ${ctesSql}
                 SELECT *
                 FROM joined_stocks
                 ORDER BY stock_date ASC, period_id ASC, product_id ASC, daily_stock_id ASC
                 LIMIT $${pagedParams.length - 1}
                 OFFSET $${pagedParams.length}`,
                pagedParams
            );

            const items = rows.map((row) => {
                const sold = Number(row.sold_quantity) || 0;
                const received = Number(row.received_stock) || 0;
                return {
                    daily_stock_id: row.daily_stock_id,
                    event_id: row.event_id,
                    event_name: row.event_name,
                    period_id: row.period_id,
                    period_location: row.period_location,
                    stock_date: row.stock_date,
                    product_id: row.product_id,
                    product_code: row.product_code ?? null,
                    product_name: row.product_name,
                    category_id: row.category_id,
                    category_name: row.category_name,
                    allocated_stock: Number(row.allocated_stock) || 0,
                    dispatched_quantity: Number(row.dispatched_quantity) || 0,
                    received_stock: received,
                    in_transit_quantity: Number(row.in_transit_quantity) || 0,
                    needs_review_quantity: Number(row.needs_review_quantity) || 0,
                    cancelled_quantity: Number(row.cancelled_quantity) || 0,
                    sold_quantity: sold,
                    manual_adjustment_available: Number(row.manual_adjustment_available) || 0,
                    remaining_stock: Number(row.remaining_stock) || 0,
                    sell_through_pct: calculatePercent(BigInt(sold), BigInt(received)),
                    sales_revenue: formatMoneyFromDb(row.sales_revenue, 'Pendapatan stok harian'),
                    sales_hpp: formatMoneyFromDb(row.sales_hpp, 'HPP stok harian'),
                };
            });

            return {
                dataset: 'daily_stocks',
                dataset_meta: {
                    grain: '1 row per (period_id, stock_date, product_id) daily event stock record',
                    timezone: 'Asia/Jakarta',
                    currency: 'IDR',
                },
                filters: {
                    from_date: filters.fromDate,
                    to_date: filters.toDate,
                    event_id: filters.eventId,
                    period_id: filters.periodId,
                    product_id: filters.productId,
                    category_id: filters.categoryId,
                },
                items,
                pagination: buildPaginationMeta({
                    page: filters.page,
                    limit: filters.limit,
                    total,
                }),
            };
        });
    }

    async function getExpensesDataset(rawFilters = {}) {
        const filters = {
            fromDate: rawFilters.fromDate ?? rawFilters.from_date ?? null,
            toDate: rawFilters.toDate ?? rawFilters.to_date ?? null,
            categoryId: rawFilters.categoryId
                ? normalizeUuid(rawFilters.categoryId)
                : rawFilters.category_id
                  ? normalizeUuid(rawFilters.category_id)
                  : null,
            reportTreatment: rawFilters.reportTreatment ?? rawFilters.report_treatment ?? null,
            paymentMethod: rawFilters.paymentMethod ?? rawFilters.payment_method ?? null,
            eventId: rawFilters.eventId
                ? normalizeUuid(rawFilters.eventId)
                : rawFilters.event_id
                  ? normalizeUuid(rawFilters.event_id)
                  : null,
            periodId: rawFilters.periodId
                ? normalizeUuid(rawFilters.periodId)
                : rawFilters.period_id
                  ? normalizeUuid(rawFilters.period_id)
                  : null,
            partnerId: rawFilters.partnerId
                ? normalizeUuid(rawFilters.partnerId)
                : rawFilters.partner_id
                  ? normalizeUuid(rawFilters.partner_id)
                  : null,
            branchId: rawFilters.branchId
                ? normalizeUuid(rawFilters.branchId)
                : rawFilters.branch_id
                  ? normalizeUuid(rawFilters.branch_id)
                  : null,
            includeVoid: parseBoolFlag(rawFilters.includeVoid ?? rawFilters.include_void, false),
            page: Number(rawFilters.page) || 1,
            limit: Number(rawFilters.limit) || 100,
        };

        const conditions = [];
        const params = [];

        if (!filters.includeVoid) {
            conditions.push(`e.status = 'POSTED'`);
        }
        if (filters.fromDate) {
            params.push(filters.fromDate);
            conditions.push(`e.transaction_date >= $${params.length}::date`);
        }
        if (filters.toDate) {
            params.push(filters.toDate);
            conditions.push(`e.transaction_date <= $${params.length}::date`);
        }
        if (filters.categoryId) {
            params.push(filters.categoryId);
            conditions.push(`e.category_id = $${params.length}`);
        }
        if (filters.reportTreatment === 'UNCLASSIFIED') {
            conditions.push('ec.report_treatment IS NULL');
        } else if (filters.reportTreatment) {
            params.push(filters.reportTreatment);
            conditions.push(`ec.report_treatment = $${params.length}`);
        }
        if (filters.paymentMethod) {
            params.push(filters.paymentMethod);
            conditions.push(`e.payment_method = $${params.length}::public.payment_method`);
        }
        if (filters.eventId) {
            params.push(filters.eventId);
            conditions.push(`ep.event_id = $${params.length}`);
        }
        if (filters.periodId) {
            params.push(filters.periodId);
            conditions.push(`e.period_id = $${params.length}`);
        }
        if (filters.partnerId) {
            params.push(filters.partnerId);
            conditions.push(`br.partner_id = $${params.length}`);
        }
        if (filters.branchId) {
            params.push(filters.branchId);
            conditions.push(`e.branch_id = $${params.length}`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        return runReadOnlySnapshot(async (client) => {
            const {
                rows: [countRow],
            } = await client.query(
                `SELECT COUNT(*)::int AS total
                 FROM public.expenses e
                 JOIN public.expense_categories ec ON ec.id = e.category_id
                 LEFT JOIN public.event_periods ep ON ep.id = e.period_id
                 LEFT JOIN public.consignment_branches br ON br.id = e.branch_id
                 ${whereSql}`,
                params
            );

            const total = countRow?.total || 0;
            const offset = (filters.page - 1) * filters.limit;
            const pagedParams = [...params, filters.limit, offset];

            const { rows } = await client.query(
                `SELECT e.id AS expense_id,
                        to_char(e.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        e.category_id,
                        ec.name AS category_name,
                        ec.report_treatment,
                        e.amount,
                        e.payment_method,
                        e.description,
                        e.status,
                        ep.event_id,
                        ev.name AS event_name,
                        e.period_id,
                        ep.location AS period_location,
                        br.partner_id,
                        cp.name AS partner_name,
                        e.branch_id,
                        br.name AS branch_name,
                        br.branch_code,
                        br.city AS branch_city,
                        CASE
                            WHEN e.period_id IS NOT NULL THEN 'EVENT'
                            WHEN e.branch_id IS NOT NULL THEN 'CONSIGNMENT'
                            ELSE 'GENERAL'
                        END AS scope_kind
                 FROM public.expenses e
                 JOIN public.expense_categories ec ON ec.id = e.category_id
                 LEFT JOIN public.event_periods ep ON ep.id = e.period_id
                 LEFT JOIN public.events ev ON ev.id = ep.event_id
                 LEFT JOIN public.consignment_branches br ON br.id = e.branch_id
                 LEFT JOIN public.consignment_partners cp ON cp.id = br.partner_id
                 ${whereSql}
                 ORDER BY e.transaction_date ASC, e.id ASC
                 LIMIT $${pagedParams.length - 1}
                 OFFSET $${pagedParams.length}`,
                pagedParams
            );

            const items = rows.map((row) => ({
                expense_id: row.expense_id,
                transaction_date: row.transaction_date,
                category_id: row.category_id,
                category_name: row.category_name,
                report_treatment: row.report_treatment ?? null,
                is_unclassified: row.report_treatment === null,
                amount: formatMoneyFromDb(row.amount, 'Nominal pengeluaran'),
                payment_method: row.payment_method,
                description: row.description ?? null,
                status: row.status,
                scope_kind: row.scope_kind,
                event_id: row.event_id,
                event_name: row.event_name,
                period_id: row.period_id,
                period_location: row.period_location,
                partner_id: row.partner_id,
                partner_name: row.partner_name,
                branch_id: row.branch_id,
                branch_name: row.branch_name,
                branch_code: row.branch_code,
                branch_city: row.branch_city,
            }));

            return {
                dataset: 'expenses',
                dataset_meta: {
                    grain: '1 row per expense record',
                    timezone: 'Asia/Jakarta',
                    currency: 'IDR',
                },
                filters: {
                    from_date: filters.fromDate,
                    to_date: filters.toDate,
                    category_id: filters.categoryId,
                    report_treatment: filters.reportTreatment,
                    payment_method: filters.paymentMethod,
                    event_id: filters.eventId,
                    period_id: filters.periodId,
                    partner_id: filters.partnerId,
                    branch_id: filters.branchId,
                    include_void: filters.includeVoid,
                },
                items,
                pagination: buildPaginationMeta({
                    page: filters.page,
                    limit: filters.limit,
                    total,
                }),
            };
        });
    }

    async function getCatalogDataset(rawFilters = {}) {
        const includeInactive = parseBoolFlag(
            rawFilters.includeInactive ?? rawFilters.include_inactive,
            true
        );

        const activeFilter = includeInactive ? '' : 'WHERE is_active = true';
        const productActiveFilter = includeInactive ? '' : 'WHERE p.is_active = true';

        return runReadOnlySnapshot(async (client) => {
            const { rows: categoryRows } = await client.query(
                `SELECT id, name, is_active
                 FROM public.product_categories
                 ${activeFilter}
                 ORDER BY name ASC, id ASC
                 LIMIT 500`
            );

            const { rows: productRows } = await client.query(
                `SELECT p.id,
                        p.product_code,
                        p.product_category_id,
                        pc.name AS category_name,
                        p.name,
                        p.retail_price,
                        p.hpp,
                        p.is_active,
                        p.can_sell_individually,
                        p.is_published,
                        p.description,
                        p.composition
                 FROM public.products p
                 LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                 ${productActiveFilter}
                 ORDER BY p.name ASC, p.id ASC
                 LIMIT 5000`
            );

            const { rows: snackboxRows } = await client.query(
                `SELECT id,
                        name,
                        packaging_cost,
                        is_active,
                        is_published,
                        description
                 FROM public.snackboxes
                 ${activeFilter}
                 ORDER BY name ASC, id ASC
                 LIMIT 1000`
            );

            const snackboxIds = snackboxRows.map((row) => row.id);
            const componentsBySnackbox = new Map();
            if (snackboxIds.length > 0) {
                const { rows: compRows } = await client.query(
                    `SELECT si.snackbox_id,
                            si.product_id,
                            p.product_code,
                            p.name AS product_name,
                            si.quantity
                     FROM public.snackbox_items si
                     JOIN public.products p ON p.id = si.product_id
                     WHERE si.snackbox_id = ANY($1::uuid[])
                     ORDER BY p.name ASC, si.product_id ASC
                     LIMIT 50000`,
                    [snackboxIds]
                );

                for (const row of compRows) {
                    if (!componentsBySnackbox.has(row.snackbox_id)) {
                        componentsBySnackbox.set(row.snackbox_id, []);
                    }
                    componentsBySnackbox.get(row.snackbox_id).push({
                        product_id: row.product_id,
                        product_code: row.product_code ?? null,
                        product_name: row.product_name,
                        quantity: Number(row.quantity),
                    });
                }
            }

            const { rows: channelRows } = await client.query(
                `SELECT id, name, channel_kind, is_active
                 FROM public.sales_channels
                 ${activeFilter}
                 ORDER BY name ASC, id ASC
                 LIMIT 100`
            );

            return {
                dataset: 'catalog',
                dataset_meta: {
                    grain: 'curated master catalog & sales channel reference snapshot',
                    timezone: 'Asia/Jakarta',
                    currency: 'IDR',
                },
                filters: {
                    include_inactive: includeInactive,
                },
                product_categories: categoryRows.map((row) => ({
                    id: row.id,
                    name: row.name,
                    is_active: row.is_active,
                })),
                products: productRows.map((row) => ({
                    id: row.id,
                    product_code: row.product_code ?? null,
                    product_category_id: row.product_category_id,
                    category_name: row.category_name,
                    name: row.name,
                    retail_price: formatMoneyFromDb(row.retail_price, 'Harga produk'),
                    hpp: formatMoneyFromDb(row.hpp, 'HPP produk'),
                    is_active: row.is_active,
                    can_sell_individually: row.can_sell_individually,
                    is_published: row.is_published,
                    description: row.description ?? null,
                    composition: row.composition ?? null,
                })),
                snackboxes: snackboxRows.map((row) => ({
                    id: row.id,
                    name: row.name,
                    packaging_cost: formatMoneyFromDb(row.packaging_cost, 'Biaya kemasan'),
                    is_active: row.is_active,
                    is_published: row.is_published,
                    description: row.description ?? null,
                    components: componentsBySnackbox.get(row.id) || [],
                })),
                sales_channels: channelRows.map((row) => ({
                    id: row.id,
                    name: row.name,
                    channel_kind: row.channel_kind,
                    is_active: row.is_active,
                })),
            };
        });
    }

    return {
        getSalesItemsDataset,
        getDailyStocksDataset,
        getExpensesDataset,
        getCatalogDataset,
    };
}

module.exports = {
    createDsDatasetService,
};
