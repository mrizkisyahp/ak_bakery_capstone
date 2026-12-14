/* eslint-disable no-console */
process.env.AK_TEST_DB_MODE = '1';

const {
    loadTestEnvFile,
    loadTestDatabaseConfig,
    verifyTestDatabaseConnection,
} = require('../src/config/testDb.config');

loadTestEnvFile();

const { createDbPool } = require('../src/config/db');

function collectPlanScans(node, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    const nodeType = node['Node Type'];
    if (nodeType && /Scan/.test(nodeType)) {
        acc.push({
            nodeType,
            relation: node['Relation Name'] || null,
            index: node['Index Name'] || null,
            actualRows: node['Actual Rows'] ?? 0,
            filter: node['Filter'] || null,
        });
    }
    if (Array.isArray(node.Plans)) {
        for (const child of node.Plans) {
            collectPlanScans(child, acc);
        }
    }
    return acc;
}

async function seedRepresentativeBenchmarkData(client) {
    const actorRes = await client.query(
        `INSERT INTO public.users (
            full_name, username, email, password, phone_number, address, role, is_active, must_change_password
         ) VALUES (
            'Benchmark Owner', 'bench_owner_' || substr(md5(random()::text), 1, 8),
            'bench_' || substr(md5(random()::text), 1, 8) || '@example.invalid',
            '$argon2id$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
            '081200000001', 'Jl. Benchmark No. 1', 'SUPERADMIN', true, false
         )
         RETURNING id`
    );
    const actorId = actorRes.rows[0].id;
    await client.query(`SELECT set_config('app.current_actor_id', $1, true)`, [actorId]);

    const catRes = await client.query(
        `INSERT INTO public.product_categories (name, is_active)
         SELECT 'Bench Category ' || g, true
         FROM generate_series(1, 10) AS g
         RETURNING id`
    );
    const categoryIds = catRes.rows.map((r) => r.id);

    const prodRes = await client.query(
        `INSERT INTO public.products (
            product_category_id, name, retail_price, hpp, is_active, can_sell_individually, is_published, description
         )
         SELECT
            ($1::uuid[])[((g - 1) % 10) + 1],
            'Bench Product ' || lpad(g::text, 4, '0'),
            (10000 + (g % 25) * 1000)::numeric(15, 2),
            (5000 + (g % 20) * 500)::numeric(15, 2),
            (g % 20 <> 0),
            (g % 5 <> 0),
            (g % 3 <> 0),
            'Synthetic product description ' || g
         FROM generate_series(1, 300) AS g
         RETURNING id`,
        [categoryIds]
    );
    const productIds = prodRes.rows.map((r) => r.id);

    // Pick a product price history id map per product
    const pphRes = await client.query(
        `SELECT DISTINCT ON (product_id) product_id, id
         FROM public.product_price_histories
         WHERE product_id = ANY($1::uuid[])
         ORDER BY product_id, effective_at DESC`,
        [productIds]
    );
    const productToPphId = new Map(pphRes.rows.map((r) => [r.product_id, r.id]));
    const pphIds = productIds.map((pid) => productToPphId.get(pid));

    const sbRes = await client.query(
        `INSERT INTO public.snackboxes (name, packaging_cost, is_active, is_published, description)
         SELECT 'Bench Snackbox ' || g, 2500.00, true, (g % 2 = 0), 'Synthetic snackbox ' || g
         FROM generate_series(1, 20) AS g
         RETURNING id`
    );
    const snackboxIds = sbRes.rows.map((r) => r.id);

    const sbVerRes = await client.query(
        `INSERT INTO public.snackbox_versions (snackbox_id, packaging_cost, effective_at, changed_by)
         SELECT id, 2500.00, now() - interval '90 days', $2
         FROM unnest($1::uuid[]) AS id
         RETURNING id, snackbox_id`,
        [snackboxIds, actorId]
    );
    const sbVersionIds = snackboxIds.map(
        (sid) => sbVerRes.rows.find((r) => r.snackbox_id === sid).id
    );

    // 3 components per snackbox
    await client.query(
        `WITH pairs AS (
            SELECT
                sb.id AS snackbox_id,
                sb.ver_id AS snackbox_version_id,
                ($3::uuid[])[((sb.idx * 3 + c - 1) % 300) + 1] AS product_id,
                (c + 1) AS quantity
            FROM unnest($1::uuid[], $2::uuid[]) WITH ORDINALITY AS sb(id, ver_id, idx)
            CROSS JOIN generate_series(1, 3) AS c
         ),
         ins_items AS (
            INSERT INTO public.snackbox_items (snackbox_id, product_id, quantity)
            SELECT snackbox_id, product_id, quantity FROM pairs
         )
         INSERT INTO public.snackbox_version_items (snackbox_version_id, product_id, quantity)
         SELECT snackbox_version_id, product_id, quantity FROM pairs`,
        [snackboxIds, sbVersionIds, productIds]
    );

    // Sales channels (4)
    const chRes = await client.query(
        `INSERT INTO public.sales_channels (name, channel_kind, is_active)
         VALUES
            ('Bench Event Channel', 'EVENT', true),
            ('Bench Consignment Channel', 'CONSIGNMENT', true),
            ('Bench Online Channel', 'ONLINE', true),
            ('Bench Direct Channel', 'DIRECT', true)
         RETURNING id, channel_kind`
    );
    const channelIds = chRes.rows.map((r) => r.id);

    const partnerRes = await client.query(
        `INSERT INTO public.consignment_partners (name, is_active)
         SELECT 'Bench Partner ' || g, true
         FROM generate_series(1, 3) AS g
         RETURNING id`
    );
    const partnerIds = partnerRes.rows.map((r) => r.id);

    const branchRes = await client.query(
        `INSERT INTO public.consignment_branches (partner_id, name, address, city, branch_code, is_active)
         SELECT
            ($1::uuid[])[((g - 1) % 3) + 1],
            'Bench Branch ' || g,
            'Jl. Cabang ' || g,
            'Depok',
            'BR' || g,
            true
         FROM generate_series(1, 6) AS g
         RETURNING id`,
        [partnerIds]
    );
    const branchIds = branchRes.rows.map((r) => r.id);

    const eventRes = await client.query(
        `INSERT INTO public.events (name, description, is_active)
         SELECT 'Bench Event ' || g, 'Event description ' || g, true
         FROM generate_series(1, 4) AS g
         RETURNING id`
    );
    const eventIds = eventRes.rows.map((r) => r.id);

    const periodRes = await client.query(
        `INSERT INTO public.event_periods (event_id, starts_at, ends_at, location)
         SELECT
            ($1::uuid[])[((g - 1) % 4) + 1],
            ('2026-09-01 00:00:00+07'::timestamptz + ((g - 1) * 5) * interval '1 day'),
            ('2026-09-01 00:00:00+07'::timestamptz + (g * 5 + 5) * interval '1 day'),
            'Bench Booth ' || g
         FROM generate_series(1, 12) AS g
         RETURNING id`,
        [eventIds]
    );
    const periodIds = periodRes.rows.map((r) => r.id);

    // 1,200 event_daily_stocks: 12 periods x 5 dates each x 20 products = 1,200 rows
    const edsRes = await client.query(
        `INSERT INTO public.event_daily_stocks (period_id, stock_date, product_id, initial_stock, real_time_stock)
         SELECT
            p.id,
            ('2026-09-01'::date + ((p.idx - 1) * 5 + d)::int),
            ($2::uuid[])[((pr - 1) % 300) + 1],
            50,
            20
         FROM unnest($1::uuid[]) WITH ORDINALITY AS p(id, idx)
         CROSS JOIN generate_series(0, 4) AS d
         CROSS JOIN generate_series(1, 20) AS pr
         RETURNING id`,
        [periodIds, productIds]
    );
    const dailyStockIds = edsRes.rows.map((r) => r.id);

    // 300 stock_deliveries + 1,200 stock_delivery_items
    const delRes = await client.query(
        `INSERT INTO public.stock_deliveries (period_id, sent_by, sent_at, dispatch_note)
         SELECT
            ($1::uuid[])[((g - 1) % 12) + 1],
            $2,
            ('2026-09-01 07:00:00+07'::timestamptz + ((g - 1) % 60) * interval '1 day'),
            'Dispatch ' || g
         FROM generate_series(1, 300) AS g
         RETURNING id`,
        [periodIds, actorId]
    );
    const deliveryIds = delRes.rows.map((r) => r.id);

    await client.query(
        `INSERT INTO public.stock_delivery_items (
            delivery_id, daily_stock_id, quantity, status, received_on, received_at, confirmed_by, confirmed_at
         )
         SELECT
            ($1::uuid[])[((idx - 1) % 300) + 1],
            eds_id,
            50,
            CASE WHEN idx % 20 = 0 THEN 'IN_TRANSIT'::public.delivery_status ELSE 'RECEIVED'::public.delivery_status END,
            CASE WHEN idx % 20 = 0 THEN NULL ELSE '2026-09-10'::date END,
            CASE WHEN idx % 20 = 0 THEN NULL ELSE '2026-09-10 08:00:00+07'::timestamptz END,
            CASE WHEN idx % 20 = 0 THEN NULL ELSE $3::uuid END,
            CASE WHEN idx % 20 = 0 THEN NULL ELSE '2026-09-10 08:00:00+07'::timestamptz END
         FROM unnest($2::uuid[]) WITH ORDINALITY AS d(eds_id, idx)`,
        [deliveryIds, dailyStockIds, actorId]
    );

    // 2,400 sales across 60 days (2026-09-01 .. 2026-10-30), 4 channels
    const salesRes = await client.query(
        `INSERT INTO public.sales (
            entry_mode, channel_id, branch_id, period_id, transaction_date, transaction_at,
            timing_basis, payment_method, total_amount, status, created_by, voided_by, voided_at, void_reason
         )
         SELECT
            CASE WHEN g % 4 = 1 THEN 'POS' ELSE 'OWNER_MANUAL' END,
            ($1::uuid[])[((g - 1) % 4) + 1],
            CASE WHEN g % 4 = 2 THEN ($2::uuid[])[((g - 1) % 6) + 1] ELSE NULL END,
            CASE WHEN g % 4 = 1 THEN ($3::uuid[])[((g - 1) % 12) + 1] ELSE NULL END,
            ('2026-09-01'::date + ((g - 1) % 60)::int),
            ('2026-09-01 10:00:00+07'::timestamptz + ((g - 1) % 60) * interval '1 day' + (g % 3600) * interval '1 second'),
            'EXACT'::public.timing_basis,
            (ARRAY['TUNAI','QRIS','TRANSFER']::public.payment_method[])[((g - 1) % 3) + 1],
            60000.00,
            CASE WHEN g % 25 = 0 THEN 'VOID'::public.financial_status ELSE 'POSTED'::public.financial_status END,
            $4,
            CASE WHEN g % 25 = 0 THEN $4::uuid ELSE NULL END,
            CASE WHEN g % 25 = 0 THEN now() ELSE NULL END,
            CASE WHEN g % 25 = 0 THEN 'Void benchmark' ELSE NULL END
         FROM generate_series(1, 2400) AS g
         RETURNING id`,
        [channelIds, branchIds, periodIds, actorId]
    );
    const saleIds = salesRes.rows.map((r) => r.id);

    // 3,600 standalone product sale_items + 1,200 snackbox sale_items
    await client.query(
        `INSERT INTO public.sale_items (
            sale_id, product_id, snackbox_id, quantity, unit_price, unit_hpp,
            packaging_cost_per_package, subtotal, hpp_total, product_price_history_id, snackbox_version_id, hpp_basis, composition_basis
         )
         SELECT
            s_id,
            ($2::uuid[])[((idx - 1) % 300) + 1],
            NULL,
            2,
            15000.00,
            8000.00,
            0.00,
            30000.00,
            16000.00,
            ($3::uuid[])[((idx - 1) % 300) + 1],
            NULL,
            'EXACT',
            NULL
         FROM (
            SELECT s_id, idx FROM unnest($1::uuid[]) WITH ORDINALITY AS t(s_id, idx)
            UNION ALL
            SELECT s_id, idx + 2400 FROM unnest($1::uuid[]) WITH ORDINALITY AS t(s_id, idx) WHERE idx <= 1200
         ) sub`,
        [saleIds, productIds, pphIds]
    );

    const sbItemsRes = await client.query(
        `INSERT INTO public.sale_items (
            sale_id, product_id, snackbox_id, quantity, unit_price, unit_hpp,
            packaging_cost_per_package, subtotal, hpp_total, product_price_history_id, snackbox_version_id, hpp_basis, composition_basis
         )
         SELECT
            s_id,
            NULL,
            ($2::uuid[])[((idx - 1) % 20) + 1],
            1,
            30000.00,
            16000.00,
            2500.00,
            30000.00,
            16000.00,
            NULL,
            ($3::uuid[])[((idx - 1) % 20) + 1],
            'HISTORY_DATE',
            'HISTORY_DATE'
         FROM unnest($1::uuid[]) WITH ORDINALITY AS t(s_id, idx)
         WHERE idx > 1200
         RETURNING id`,
        [saleIds, snackboxIds, sbVerIdsFallback(sbVersionIds)]
    );
    const snackboxSaleItemIds = sbItemsRes.rows.map((r) => r.id);

    // 3 components per snackbox sale_item = 3,600 rows
    await client.query(
        `INSERT INTO public.sale_item_components (
            sale_item_id, product_id, quantity_per_package, unit_hpp, price_history_id, hpp_basis
         )
         SELECT
            si_id,
            ($2::uuid[])[((idx * 3 + c - 1) % 300) + 1],
            2,
            2250.00,
            ($3::uuid[])[((idx * 3 + c - 1) % 300) + 1],
            'HISTORY_DATE'
         FROM unnest($1::uuid[]) WITH ORDINALITY AS s(si_id, idx)
         CROSS JOIN generate_series(1, 3) AS c`,
        [snackboxSaleItemIds, productIds, pphIds]
    );

    // Income categories + 500 incomes
    const incCatRes = await client.query(
        `INSERT INTO public.income_categories (name, income_class, is_active)
         VALUES ('Bench Other Rev', 'OTHER_REVENUE', true), ('Bench Capital', 'CAPITAL', true)
         RETURNING id`
    );
    const incCatIds = incCatRes.rows.map((r) => r.id);
    await client.query(
        `INSERT INTO public.incomes (category_id, transaction_date, amount, payment_method, description, status, created_by)
         SELECT
            ($1::uuid[])[((g - 1) % 2) + 1],
            ('2026-09-01'::date + ((g - 1) % 60)::int),
            25000.00,
            (ARRAY['TUNAI','QRIS','TRANSFER']::public.payment_method[])[((g - 1) % 3) + 1],
            'Bench income ' || g,
            'POSTED',
            $2
         FROM generate_series(1, 500) AS g`,
        [incCatIds, actorId]
    );

    // Expense categories + 1,000 expenses
    const expCatRes = await client.query(
        `INSERT INTO public.expense_categories (name, is_active, report_treatment)
         VALUES
            ('Bench Ops 1', true, 'OPERATING_EXPENSE'),
            ('Bench Ops 2', true, 'OPERATING_EXPENSE'),
            ('Bench Cogs', true, 'COGS_PURCHASE'),
            ('Bench Draw', true, 'OWNER_DRAW_OR_PETTY_CASH')
         RETURNING id`
    );
    const expCatIds = expCatRes.rows.map((r) => r.id);
    await client.query(
        `INSERT INTO public.expenses (category_id, transaction_date, amount, payment_method, description, period_id, branch_id, status, created_by)
         SELECT
            ($1::uuid[])[((g - 1) % 4) + 1],
            ('2026-09-01'::date + ((g - 1) % 60)::int),
            15000.00,
            (ARRAY['TUNAI','QRIS','TRANSFER']::public.payment_method[])[((g - 1) % 3) + 1],
            'Bench expense ' || g,
            CASE WHEN g % 3 = 1 THEN ($2::uuid[])[((g - 1) % 12) + 1] ELSE NULL END,
            CASE WHEN g % 3 = 2 THEN ($3::uuid[])[((g - 1) % 6) + 1] ELSE NULL END,
            'POSTED',
            $4
         FROM generate_series(1, 1000) AS g`,
        [expCatIds, periodIds, branchIds, actorId]
    );

    await client.query(
        `ANALYZE public.product_categories, public.products, public.product_price_histories,
                 public.snackboxes, public.snackbox_items, public.event_daily_stocks,
                 public.stock_deliveries, public.stock_delivery_items, public.sales,
                 public.sale_items, public.sale_item_components, public.incomes, public.expenses`
    );

    return {
        categoryId: categoryIds[0],
        fromDate: '2026-09-15',
        toDate: '2026-10-15',
        stockFromDate: '2026-09-10',
        stockToDate: '2026-09-24',
        codedProductIds: productIds.slice(0, 66),
    };
}

function sbVerIdsFallback(arr) {
    return arr;
}

function buildBenchmarkQueries(ctx) {
    return [
        {
            name: 'Q1_financial_summary_sales',
            sql: `WITH filtered_sales AS (
                    SELECT s.id, s.channel_id, sc.name AS channel_name, sc.channel_kind,
                           s.branch_id, br.name AS branch_name, br.branch_code, br.city AS branch_city,
                           br.partner_id, cp.name AS partner_name, s.period_id, ep.event_id,
                           ev.name AS event_name, ep.location AS period_location,
                           ep.starts_at AS period_starts_at, ep.ends_at AS period_ends_at,
                           s.transaction_date, s.payment_method, s.status, s.total_amount
                    FROM public.sales s
                    JOIN public.sales_channels sc ON sc.id = s.channel_id
                    LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                    LEFT JOIN public.consignment_partners cp ON cp.id = br.partner_id
                    LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                    LEFT JOIN public.events ev ON ev.id = ep.event_id
                    WHERE s.transaction_date >= $1::date AND s.transaction_date <= $2::date
                  ),
                  sale_hpp AS (
                    SELECT si.sale_id, COALESCE(SUM(si.hpp_total), 0)::numeric(26, 2) AS hpp_total
                    FROM public.sale_items si
                    JOIN filtered_sales fs ON fs.id = si.sale_id
                    WHERE fs.status = 'POSTED'
                    GROUP BY si.sale_id
                  )
                  SELECT fs.channel_id, fs.channel_name, fs.channel_kind,
                         COUNT(*) FILTER (WHERE fs.status = 'POSTED')::int AS posted_transactions,
                         COUNT(*) FILTER (WHERE fs.status = 'VOID')::int AS void_transactions,
                         COALESCE(SUM(CASE WHEN fs.status = 'POSTED' THEN fs.total_amount ELSE 0 END), 0)::numeric(26, 2) AS total_revenue,
                         COALESCE(SUM(CASE WHEN fs.status = 'POSTED' THEN COALESCE(sh.hpp_total, 0) ELSE 0 END), 0)::numeric(26, 2) AS total_hpp
                  FROM filtered_sales fs
                  LEFT JOIN sale_hpp sh ON sh.sale_id = fs.id
                  GROUP BY fs.channel_id, fs.channel_name, fs.channel_kind
                  ORDER BY total_revenue DESC, fs.channel_name ASC`,
            params: [ctx.fromDate, ctx.toDate],
        },
        {
            name: 'Q2_financial_summary_expenses',
            sql: `SELECT ec.id AS category_id, ec.name AS category_name, ec.report_treatment,
                         COUNT(*)::int AS posted_transactions,
                         COALESCE(SUM(e.amount), 0)::numeric(26, 2) AS total_amount
                  FROM public.expenses e
                  JOIN public.expense_categories ec ON ec.id = e.category_id
                  LEFT JOIN public.event_periods ep ON ep.id = e.period_id
                  LEFT JOIN public.consignment_branches b ON b.id = e.branch_id
                  WHERE e.status = 'POSTED'
                    AND e.transaction_date >= $1::date
                    AND e.transaction_date <= $2::date
                  GROUP BY ec.id, ec.name, ec.report_treatment
                  ORDER BY total_amount DESC, ec.name ASC`,
            params: [ctx.fromDate, ctx.toDate],
        },
        {
            name: 'Q3_product_sales_with_snackboxes',
            sql: `WITH filtered_sales AS (
                    SELECT s.id
                    FROM public.sales s
                    JOIN public.sales_channels sc ON sc.id = s.channel_id
                    LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                    LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                    WHERE s.status = 'POSTED'
                      AND s.transaction_date >= $1::date
                      AND s.transaction_date <= $2::date
                  ),
                  standalone_agg AS (
                    SELECT si.product_id,
                           COALESCE(SUM(si.quantity), 0)::bigint AS standalone_units_sold,
                           COALESCE(SUM(si.subtotal), 0)::numeric(26, 2) AS standalone_revenue,
                           COALESCE(SUM(si.hpp_total), 0)::numeric(26, 2) AS standalone_hpp
                    FROM public.sale_items si
                    JOIN filtered_sales fs ON fs.id = si.sale_id
                    WHERE si.product_id IS NOT NULL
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
                    GROUP BY sic.product_id
                  ),
                  combined_products AS (
                    SELECT p.id AS product_id, p.name AS product_name, p.product_category_id AS category_id,
                           pc.name AS category_name, p.can_sell_individually,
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
                    WHERE (sa.product_id IS NOT NULL OR ca.product_id IS NOT NULL)
                  )
                  SELECT * FROM combined_products
                  ORDER BY total_units_sold DESC, product_id ASC
                  LIMIT 50 OFFSET 0`,
            params: [ctx.fromDate, ctx.toDate],
        },
        {
            name: 'Q4_event_stock_utilization_by_date',
            sql: `WITH filtered_stocks AS (
                    SELECT eds.id AS daily_stock_id, ep.event_id, ev.name AS event_name,
                           eds.period_id, ep.location AS period_location, eds.stock_date,
                           eds.product_id, p.name AS product_name, p.product_category_id AS category_id,
                           pc.name AS category_name, eds.initial_stock, eds.real_time_stock
                    FROM public.event_daily_stocks eds
                    JOIN public.event_periods ep ON ep.id = eds.period_id
                    JOIN public.events ev ON ev.id = ep.event_id
                    JOIN public.products p ON p.id = eds.product_id
                    LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                    WHERE eds.stock_date >= $1::date AND eds.stock_date <= $2::date
                  ),
                  delivery_agg AS (
                    SELECT sdi.daily_stock_id,
                           COALESCE(SUM(sdi.quantity), 0)::bigint AS dispatched_quantity,
                           COALESCE(SUM(sdi.quantity) FILTER (WHERE sdi.status = 'RECEIVED'), 0)::bigint AS received_stock
                    FROM public.stock_delivery_items sdi
                    JOIN filtered_stocks fs ON fs.daily_stock_id = sdi.daily_stock_id
                    GROUP BY sdi.daily_stock_id
                  ),
                  sales_agg AS (
                    SELECT s.period_id, s.transaction_date, si.product_id,
                           COALESCE(SUM(si.quantity), 0)::bigint AS sold_quantity,
                           COALESCE(SUM(si.subtotal), 0)::numeric(26, 2) AS sales_revenue
                    FROM public.sales s
                    JOIN public.sale_items si ON si.sale_id = s.id
                    WHERE s.status = 'POSTED' AND s.period_id IS NOT NULL AND si.product_id IS NOT NULL
                      AND EXISTS (
                        SELECT 1 FROM filtered_stocks fs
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
                  )
                  SELECT fs.daily_stock_id, to_char(fs.stock_date, 'YYYY-MM-DD') AS stock_date,
                         fs.product_name, COALESCE(da.received_stock, 0)::bigint AS received_stock,
                         COALESCE(sa.sold_quantity, 0)::bigint AS sold_quantity
                  FROM filtered_stocks fs
                  LEFT JOIN delivery_agg da ON da.daily_stock_id = fs.daily_stock_id
                  LEFT JOIN sales_agg sa ON sa.period_id = fs.period_id
                    AND sa.transaction_date = fs.stock_date
                    AND sa.product_id = fs.product_id
                  LEFT JOIN history_agg ha ON ha.daily_stock_id = fs.daily_stock_id
                  ORDER BY fs.stock_date DESC, fs.daily_stock_id ASC
                  LIMIT 50 OFFSET 0`,
            params: [ctx.stockFromDate, ctx.stockToDate],
        },
        {
            name: 'Q5_public_catalog_products',
            sql: `SELECT p.id, p.product_category_id AS category_id, c.name AS category_name,
                         p.name, p.retail_price, p.description, p.composition
                  FROM public.products p
                  INNER JOIN public.product_categories c ON c.id = p.product_category_id
                  WHERE p.is_active = true
                    AND p.is_published = true
                    AND p.can_sell_individually = true
                  ORDER BY p.name ASC, p.id ASC
                  LIMIT 20 OFFSET 0`,
            params: [],
        },
        {
            name: 'Q5b_public_catalog_products_by_category',
            sql: `SELECT p.id, p.product_category_id AS category_id, c.name AS category_name,
                         p.name, p.retail_price, p.description, p.composition
                  FROM public.products p
                  INNER JOIN public.product_categories c ON c.id = p.product_category_id
                  WHERE p.is_active = true
                    AND p.is_published = true
                    AND p.can_sell_individually = true
                    AND p.product_category_id = $1
                  ORDER BY p.name ASC, p.id ASC
                  LIMIT 20 OFFSET 0`,
            params: [ctx.categoryId],
        },
        {
            name: 'Q6_ds_sales_items_export',
            sql: `WITH filtered_sales AS (
                    SELECT s.id AS sale_id, to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                           s.transaction_at, s.timing_basis, s.entry_mode, s.status AS sale_status,
                           s.payment_method, s.total_amount AS sale_total_amount, s.channel_id,
                           sc.name AS channel_name, sc.channel_kind, br.partner_id, cp.name AS partner_name,
                           s.branch_id, br.name AS branch_name, ep.event_id, ev.name AS event_name,
                           s.period_id, ep.location AS period_location
                    FROM public.sales s
                    JOIN public.sales_channels sc ON sc.id = s.channel_id
                    LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                    LEFT JOIN public.consignment_partners cp ON cp.id = br.partner_id
                    LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                    LEFT JOIN public.events ev ON ev.id = ep.event_id
                    WHERE s.status = 'POSTED'
                      AND s.transaction_date >= $1::date
                      AND s.transaction_date <= $2::date
                  ),
                  unified_lines AS (
                    SELECT fs.sale_id, si.id AS sale_item_id, si.id AS line_id, 'PRODUCT'::text AS line_type, 1 AS line_rank,
                           fs.transaction_date, si.product_id, si.quantity::bigint AS quantity, si.subtotal AS revenue
                    FROM filtered_sales fs
                    JOIN public.sale_items si ON si.sale_id = fs.sale_id
                    JOIN public.products p ON p.id = si.product_id
                    WHERE si.product_id IS NOT NULL
                    UNION ALL
                    SELECT fs.sale_id, si.id AS sale_item_id, si.id AS line_id, 'SNACKBOX'::text AS line_type, 2 AS line_rank,
                           fs.transaction_date, NULL::uuid AS product_id, si.quantity::bigint AS quantity, si.subtotal AS revenue
                    FROM filtered_sales fs
                    JOIN public.sale_items si ON si.sale_id = fs.sale_id
                    JOIN public.snackboxes sb ON sb.id = si.snackbox_id
                    WHERE si.snackbox_id IS NOT NULL
                    UNION ALL
                    SELECT fs.sale_id, si.id AS sale_item_id, sic.id AS line_id, 'PACKAGE_COMPONENT'::text AS line_type, 3 AS line_rank,
                           fs.transaction_date, sic.product_id, (si.quantity::bigint * sic.quantity_per_package::bigint) AS quantity, 0.00::numeric(18, 2) AS revenue
                    FROM filtered_sales fs
                    JOIN public.sale_items si ON si.sale_id = fs.sale_id
                    JOIN public.sale_item_components sic ON sic.sale_item_id = si.id
                    JOIN public.products cp_prod ON cp_prod.id = sic.product_id
                    WHERE si.snackbox_id IS NOT NULL
                  )
                  SELECT ul.* FROM unified_lines ul
                  ORDER BY ul.transaction_date ASC, ul.sale_id ASC, ul.sale_item_id ASC, ul.line_rank ASC, ul.line_id ASC
                  LIMIT 100 OFFSET 0`,
            params: [ctx.fromDate, ctx.toDate],
        },
        {
            name: 'Q7_ds_daily_stocks_export',
            sql: `WITH filtered_stocks AS (
                    SELECT eds.id AS daily_stock_id, ep.event_id, eds.period_id, eds.stock_date,
                           eds.product_id, eds.initial_stock, eds.real_time_stock
                    FROM public.event_daily_stocks eds
                    JOIN public.event_periods ep ON ep.id = eds.period_id
                    JOIN public.events ev ON ev.id = ep.event_id
                    JOIN public.products p ON p.id = eds.product_id
                    WHERE eds.stock_date >= $1::date AND eds.stock_date <= $2::date
                  ),
                  delivery_agg AS (
                    SELECT sdi.daily_stock_id,
                           COALESCE(SUM(sdi.quantity), 0)::bigint AS dispatched_quantity,
                           COALESCE(SUM(sdi.quantity) FILTER (WHERE sdi.status = 'RECEIVED'), 0)::bigint AS received_stock
                    FROM public.stock_delivery_items sdi
                    JOIN filtered_stocks fs ON fs.daily_stock_id = sdi.daily_stock_id
                    GROUP BY sdi.daily_stock_id
                  )
                  SELECT fs.daily_stock_id, to_char(fs.stock_date, 'YYYY-MM-DD') AS stock_date,
                         fs.period_id, fs.product_id, COALESCE(da.received_stock, 0)::bigint AS received_stock
                  FROM filtered_stocks fs
                  LEFT JOIN delivery_agg da ON da.daily_stock_id = fs.daily_stock_id
                  ORDER BY stock_date ASC, fs.period_id ASC, fs.product_id ASC, fs.daily_stock_id ASC
                  LIMIT 100 OFFSET 0`,
            params: [ctx.stockFromDate, ctx.stockToDate],
        },
        {
            name: 'Q8_public_best_sellers',
            sql: `WITH latest_sale AS (
                    SELECT MAX(transaction_date) AS max_date
                    FROM public.sales
                    WHERE status = 'POSTED'
                  ),
                  recent_sales AS (
                    SELECT s.id
                    FROM public.sales s
                    CROSS JOIN latest_sale ls
                    WHERE s.status = 'POSTED'
                      AND ls.max_date IS NOT NULL
                      AND s.transaction_date >= (ls.max_date - ($2::int - 1))
                  )
                  SELECT
                    p.id,
                    p.product_category_id AS category_id,
                    c.name AS category_name,
                    p.name,
                    p.retail_price,
                    p.description,
                    p.composition
                  FROM recent_sales rs
                  INNER JOIN public.sale_items si
                      ON si.sale_id = rs.id
                     AND si.product_id IS NOT NULL
                  INNER JOIN public.products p
                      ON p.id = si.product_id
                  INNER JOIN public.product_categories c
                      ON c.id = p.product_category_id
                  WHERE p.is_active = true
                    AND p.is_published = true
                    AND p.can_sell_individually = true
                  GROUP BY
                    p.id,
                    p.product_category_id,
                    c.name,
                    p.name,
                    p.retail_price,
                    p.description,
                    p.composition
                  ORDER BY SUM(si.quantity) DESC, p.name ASC, p.id ASC
                  LIMIT $1`,
            params: [4, 30],
        },
        {
            name: 'Q9_public_events_listing',
            sql: `WITH ref_time AS (
                    SELECT NOW() AS ts
                  ),
                  event_classified AS (
                    SELECT
                        e.id,
                        e.name,
                        e.description,
                        e.image_url,
                        primary_period.starts_at AS primary_starts_at,
                        primary_period.ends_at AS primary_ends_at,
                        primary_period.location AS primary_location,
                        primary_period.computed_status AS status
                    FROM public.events e
                    CROSS JOIN ref_time rt
                    CROSS JOIN LATERAL (
                        SELECT
                            ep.id,
                            ep.starts_at,
                            ep.ends_at,
                            ep.location,
                            CASE
                                WHEN ep.starts_at <= rt.ts AND ep.ends_at > rt.ts THEN 'ongoing'
                                WHEN ep.starts_at > rt.ts THEN 'upcoming'
                                ELSE 'completed'
                            END AS computed_status,
                            CASE
                                WHEN ep.starts_at <= rt.ts AND ep.ends_at > rt.ts THEN 1
                                WHEN ep.starts_at > rt.ts THEN 2
                                ELSE 3
                            END AS priority_rank
                        FROM public.event_periods ep
                        WHERE ep.event_id = e.id
                        ORDER BY
                            priority_rank ASC,
                            CASE
                                WHEN ep.starts_at > rt.ts OR (ep.starts_at <= rt.ts AND ep.ends_at > rt.ts)
                                    THEN ep.starts_at
                            END ASC NULLS LAST,
                            CASE WHEN ep.ends_at <= rt.ts THEN ep.ends_at END DESC NULLS LAST,
                            CASE WHEN ep.ends_at <= rt.ts THEN ep.starts_at END DESC NULLS LAST,
                            ep.id ASC
                        LIMIT 1
                    ) primary_period
                    WHERE e.is_active = true
                  )
                  SELECT id, name, description, image_url, primary_starts_at, primary_ends_at, primary_location, status
                  FROM event_classified
                  ORDER BY
                    CASE status WHEN 'ongoing' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END ASC,
                    CASE WHEN status IN ('ongoing', 'upcoming') THEN primary_starts_at END ASC NULLS LAST,
                    CASE WHEN status = 'completed' THEN primary_ends_at END DESC NULLS LAST,
                    id ASC
                  LIMIT $1 OFFSET $2`,
            params: [20, 0],
        },
        {
            name: 'Q10_forecast_weekly_features',
            sql: `SELECT
                    si.product_id,
                    to_char(
                        (s.transaction_date - (((EXTRACT(DOW FROM s.transaction_date)::int + 4) % 7)))::date,
                        'YYYY-MM-DD'
                    ) AS week_start,
                    SUM(si.quantity)::bigint AS weekly_qty
                  FROM public.sales s
                  INNER JOIN public.sales_channels sc
                      ON sc.id = s.channel_id
                  INNER JOIN public.sale_items si
                      ON si.sale_id = s.id
                  WHERE s.status = 'POSTED'
                    AND sc.channel_kind = 'CONSIGNMENT'
                    AND s.transaction_date >= $1::date
                    AND s.transaction_date <= $2::date
                    AND si.product_id = ANY($3::uuid[])
                  GROUP BY
                    si.product_id,
                    (s.transaction_date - (((EXTRACT(DOW FROM s.transaction_date)::int + 4) % 7)))::date`,
            params: [ctx.fromDate, ctx.toDate, ctx.codedProductIds],
        },
        {
            name: 'Q11_dashboard_available_years',
            sql: `SELECT DISTINCT y::int AS yr
                  FROM (
                    SELECT EXTRACT(YEAR FROM transaction_date)::int AS y FROM public.sales WHERE status = 'POSTED'
                    UNION
                    SELECT EXTRACT(YEAR FROM transaction_date)::int AS y FROM public.expenses WHERE status = 'POSTED'
                    UNION
                    SELECT EXTRACT(YEAR FROM submitted_at AT TIME ZONE 'Asia/Jakarta')::int AS y FROM public.feedbacks WHERE deleted_at IS NULL
                  ) years
                  WHERE y IS NOT NULL
                  ORDER BY yr DESC`,
            params: [],
        },
        {
            name: 'Q12_dashboard_recent_price_changes',
            sql: `WITH ordered AS (
                    SELECT
                        pph.id AS price_history_id,
                        pph.product_id,
                        p.name AS product_name,
                        pph.effective_at,
                        pph.retail_price AS new_retail_price,
                        pph.hpp AS new_hpp,
                        LAG(pph.retail_price) OVER (PARTITION BY pph.product_id ORDER BY pph.effective_at ASC, pph.id ASC) AS old_retail_price,
                        LAG(pph.hpp) OVER (PARTITION BY pph.product_id ORDER BY pph.effective_at ASC, pph.id ASC) AS old_hpp
                    FROM public.product_price_histories pph
                    JOIN public.products p ON p.id = pph.product_id
                    WHERE p.is_active = TRUE
                  )
                  SELECT price_history_id, product_id, product_name, effective_at, old_retail_price, new_retail_price, old_hpp, new_hpp
                  FROM ordered
                  WHERE old_retail_price IS NOT NULL
                    AND (old_retail_price IS DISTINCT FROM new_retail_price OR old_hpp IS DISTINCT FROM new_hpp)
                  ORDER BY effective_at DESC, price_history_id DESC
                  LIMIT 5`,
            params: [],
        },
        {
            name: 'Q13_dashboard_product_pareto',
            sql: `WITH standalone AS (
                    SELECT si.product_id, SUM(si.quantity)::bigint AS standalone_units
                    FROM public.sale_items si
                    JOIN public.sales s ON s.id = si.sale_id
                    WHERE si.product_id IS NOT NULL
                      AND s.status = 'POSTED'
                      AND s.transaction_date >= $1::date
                      AND s.transaction_date <= $2::date
                    GROUP BY si.product_id
                  ),
                  components AS (
                    SELECT sic.product_id, SUM(si.quantity * sic.quantity_per_package)::bigint AS component_units
                    FROM public.sale_item_components sic
                    JOIN public.sale_items si ON si.id = sic.sale_item_id
                    JOIN public.sales s ON s.id = si.sale_id
                    WHERE s.status = 'POSTED'
                      AND s.transaction_date >= $1::date
                      AND s.transaction_date <= $2::date
                    GROUP BY sic.product_id
                  ),
                  combined AS (
                    SELECT
                        COALESCE(st.product_id, cp.product_id) AS product_id,
                        COALESCE(st.standalone_units, 0)::bigint AS standalone_units,
                        COALESCE(cp.component_units, 0)::bigint AS snackbox_component_units,
                        (COALESCE(st.standalone_units, 0) + COALESCE(cp.component_units, 0))::bigint AS real_units
                    FROM standalone st
                    FULL OUTER JOIN components cp ON cp.product_id = st.product_id
                  )
                  SELECT c.product_id, p.name AS product_name, c.standalone_units, c.snackbox_component_units, c.real_units
                  FROM combined c
                  JOIN public.products p ON p.id = c.product_id
                  WHERE c.real_units > 0
                  ORDER BY c.real_units DESC, p.name ASC`,
            params: [ctx.fromDate, ctx.toDate],
        },
    ];
}

async function main() {
    const jsonMode = process.argv.includes('--json');
    const testDbConfig = loadTestDatabaseConfig(process.env);
    const pool = createDbPool(process.env);
    let client = null;

    try {
        await verifyTestDatabaseConnection(pool, testDbConfig);
        client = await pool.connect();
        await client.query('BEGIN');
        const ctx = await seedRepresentativeBenchmarkData(client);
        const queries = buildBenchmarkQueries(ctx);
        const results = [];

        for (const q of queries) {
            const explainSql = `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${q.sql}`;
            const res = await client.query(explainSql, q.params);
            const planWrapper = res.rows[0]['QUERY PLAN'][0];
            const plan = planWrapper.Plan;
            const scans = collectPlanScans(plan);
            const seqScans = scans
                .filter((s) => s.nodeType === 'Seq Scan')
                .map((s) => s.relation);

            results.push({
                name: q.name,
                planningTimeMs: Number(planWrapper['Planning Time'].toFixed(3)),
                executionTimeMs: Number(planWrapper['Execution Time'].toFixed(3)),
                sharedHitBlocks: plan['Shared Hit Blocks'] ?? 0,
                sharedReadBlocks: plan['Shared Read Blocks'] ?? 0,
                actualRows: plan['Actual Rows'] ?? 0,
                scans: scans.map((s) => ({
                    nodeType: s.nodeType,
                    relation: s.relation,
                    index: s.index,
                    actualRows: s.actualRows,
                })),
                seqScans,
            });
        }

        if (jsonMode) {
            console.log(JSON.stringify({ results }, null, 2));
        } else {
            console.log(`EXPLAIN (ANALYZE, BUFFERS) Audit on ${testDbConfig.database} (rolled back safely):`);
            for (const r of results) {
                const scanSummary = r.scans
                    .map((s) => `${s.nodeType}(${s.relation || ''}${s.index ? `:${s.index}` : ''}, rows=${s.actualRows})`)
                    .join(' | ');
                console.log(
                    `- ${r.name}: exec=${r.executionTimeMs}ms plan=${r.planningTimeMs}ms hit=${r.sharedHitBlocks} read=${r.sharedReadBlocks} rows=${r.actualRows}`
                );
                console.log(`  scans: ${scanSummary}`);
            }
        }
    } finally {
        if (client) {
            await client.query('ROLLBACK').catch(() => {});
            client.release();
        }
        await pool.end().catch(() => {});
    }
}

main().catch((err) => {
    console.error('[AUDIT_PERF_FAILED]', err);
    process.exitCode = 1;
});
