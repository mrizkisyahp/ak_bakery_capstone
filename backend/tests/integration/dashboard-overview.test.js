const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, pool } = require('../helpers/testServer');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_dash_${Date.now()}`;

describe('Overall Dashboard Owner — Overview & 4 Drill-Down Integration Tests', () => {
    let baseUrl;
    let closeServer;
    let authConfig;

    let ownerId;
    let ownerCookie;
    let adminCookie;
    let spgCookie;

    const created = {
        users: [],
        productCategories: [],
        products: [],
        snackboxes: [],
        channels: [],
        partners: [],
        branches: [],
        events: [],
        periods: [],
        sales: [],
        incomeCategories: [],
        incomes: [],
        expenseCategories: [],
        expenses: [],
        feedbackLinks: [],
        feedbacks: [],
    };

    let catSaltId;
    let catSweetId;
    let prodSaltId;
    let prodChocoId;
    let prodInactiveId;
    let sbAId;
    let chConsignId;
    let chEventId;
    let chOnlineId;
    let brBandungId;
    let brDepokId;
    let period1Id;
    let expCatOpId;
    let expCatCogsId;
    let expCatNullId;

    async function createUserAndSession(role, suffix) {
        const passwordHash = await hashPassword('Password123!');
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${username}@example.test`;
        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (username, email, password, full_name, phone_number, address, role, is_active, must_change_password)
             VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Dashboard Test', $5::public.user_role, true, false)
             RETURNING id`,
            [username, email, passwordHash, `User ${suffix}`, role]
        );
        created.users.push(user.id);

        const rawToken = generateToken();
        await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '1 day')`,
            [user.id, hashToken(rawToken)]
        );
        return { userId: user.id, cookie: `${authConfig.sessionCookieName}=${rawToken}` };
    }

    async function apiGet(path, cookie = ownerCookie) {
        const headers = { Origin: ORIGIN };
        if (cookie) headers.Cookie = cookie;
        const res = await fetch(`${baseUrl}${path}`, { method: 'GET', headers });
        const body = await res.json();
        return { status: res.status, headers: res.headers, body };
    }

    before(async () => {
        authConfig = loadAuthConfig();
        const started = await startTestServer(appModule);
        baseUrl = started.baseUrl;
        closeServer = started.close;

        const owner = await createUserAndSession('SUPERADMIN', 'owner');
        const admin = await createUserAndSession('ADMIN', 'admin');
        const spg = await createUserAndSession('SPG', 'spg');
        ownerId = owner.userId;
        ownerCookie = owner.cookie;
        adminCookie = admin.cookie;
        spgCookie = spg.cookie;

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query(`SELECT set_config('app.current_actor_id', $1, true)`, [ownerId]);

            // 1. Categories & Products (triggers auto-insert initial product_price_histories)
            const { rows: [c1] } = await client.query(
                `INSERT INTO public.product_categories (name, is_active) VALUES ($1, true) RETURNING id`,
                [`${TEST_PREFIX}_Salt`]
            );
            const { rows: [c2] } = await client.query(
                `INSERT INTO public.product_categories (name, is_active) VALUES ($1, true) RETURNING id`,
                [`${TEST_PREFIX}_Sweet`]
            );
            catSaltId = c1.id;
            catSweetId = c2.id;
            created.productCategories.push(catSaltId, catSweetId);

            const { rows: [p1] } = await client.query(
                `INSERT INTO public.products (product_category_id, name, retail_price, hpp, is_active, can_sell_individually)
                 VALUES ($1, $2, 18000.00, 9000.00, true, true) RETURNING id`,
                [catSaltId, `${TEST_PREFIX}_SaltBread`]
            );
            const { rows: [p2] } = await client.query(
                `INSERT INTO public.products (product_category_id, name, retail_price, hpp, is_active, can_sell_individually)
                 VALUES ($1, $2, 15000.00, 7500.00, true, true) RETURNING id`,
                [catSweetId, `${TEST_PREFIX}_ChocoBun`]
            );
            const { rows: [p3] } = await client.query(
                `INSERT INTO public.products (product_category_id, name, retail_price, hpp, is_active, can_sell_individually)
                 VALUES ($1, $2, 12000.00, 6000.00, false, true) RETURNING id`,
                [catSweetId, `${TEST_PREFIX}_InactiveBun`]
            );
            prodSaltId = p1.id;
            prodChocoId = p2.id;
            prodInactiveId = p3.id;
            created.products.push(prodSaltId, prodChocoId, prodInactiveId);

            // Set initial price history timestamps back to 2026-09-01, then add real price change on 2026-12-08
            await client.query(
                `UPDATE public.product_price_histories SET effective_at = '2026-09-01T01:00:00Z'
                 WHERE product_id = ANY($1::uuid[])`,
                [[prodSaltId, prodChocoId, prodInactiveId]]
            );
            await client.query(
                `INSERT INTO public.product_price_histories (product_id, retail_price, hpp, effective_at, changed_by)
                 VALUES ($1, 20000.00, 10800.00, '2026-12-08T02:00:00Z', $2)`,
                [prodSaltId, ownerId]
            );
            // Real change on inactive product -> must be excluded from recent_price_changes
            await client.query(
                `INSERT INTO public.product_price_histories (product_id, retail_price, hpp, effective_at, changed_by)
                 VALUES ($1, 13000.00, 6500.00, '2026-12-09T02:00:00Z', $2)`,
                [prodInactiveId, ownerId]
            );

            // 2. Snackbox
            const { rows: [sb] } = await client.query(
                `INSERT INTO public.snackboxes (name, packaging_cost, is_active) VALUES ($1, 2000.00, true) RETURNING id`,
                [`${TEST_PREFIX}_BoxA`]
            );
            sbAId = sb.id;
            created.snackboxes.push(sbAId);

            const { rows: [sbVer] } = await client.query(
                `INSERT INTO public.snackbox_versions (snackbox_id, packaging_cost, effective_at, changed_by)
                 VALUES ($1, 2000.00, '2026-09-01T00:00:00Z', $2) RETURNING id`,
                [sbAId, ownerId]
            );

            // 3. Channels, Partners, Branches, Events, Periods
            const { rows: [chC] } = await client.query(
                `INSERT INTO public.sales_channels (name, channel_kind, is_active) VALUES ($1, 'CONSIGNMENT', true) RETURNING id`,
                [`${TEST_PREFIX}_Transmart`]
            );
            const { rows: [chE] } = await client.query(
                `INSERT INTO public.sales_channels (name, channel_kind, is_active) VALUES ($1, 'EVENT', true) RETURNING id`,
                [`${TEST_PREFIX}_EventBooth`]
            );
            const { rows: [chO] } = await client.query(
                `INSERT INTO public.sales_channels (name, channel_kind, is_active) VALUES ($1, 'ONLINE', true) RETURNING id`,
                [`${TEST_PREFIX}_GoFood`]
            );
            chConsignId = chC.id;
            chEventId = chE.id;
            chOnlineId = chO.id;
            created.channels.push(chConsignId, chEventId, chOnlineId);

            const { rows: [partner] } = await client.query(
                `INSERT INTO public.consignment_partners (name, is_active) VALUES ($1, true) RETURNING id`,
                [`${TEST_PREFIX}_Partner`]
            );
            created.partners.push(partner.id);

            const { rows: [b1] } = await client.query(
                `INSERT INTO public.consignment_branches (partner_id, name, city, is_active) VALUES ($1, $2, 'Bandung', true) RETURNING id`,
                [partner.id, `${TEST_PREFIX}_TransmartBB`]
            );
            const { rows: [b2] } = await client.query(
                `INSERT INTO public.consignment_branches (partner_id, name, city, is_active) VALUES ($1, $2, 'Depok', true) RETURNING id`,
                [partner.id, `${TEST_PREFIX}_TransmartDPK`]
            );
            brBandungId = b1.id;
            brDepokId = b2.id;
            created.branches.push(brBandungId, brDepokId);

            const { rows: [ev] } = await client.query(
                `INSERT INTO public.events (name, is_published) VALUES ($1, true) RETURNING id`,
                [`${TEST_PREFIX}_BazarPemkot`]
            );
            created.events.push(ev.id);

            const { rows: [ep] } = await client.query(
                `INSERT INTO public.event_periods (event_id, starts_at, ends_at, location)
                 VALUES ($1, '2026-12-01T01:00:00Z', '2026-12-15T14:00:00Z', 'Balai Kota') RETURNING id`,
                [ev.id]
            );
            period1Id = ep.id;
            created.periods.push(period1Id);

            // 4. Sales in custom range 2026-12-01..2026-12-14 (comparison: 2026-11-17..2026-11-30)
            // Sale 1 (CONSIGNMENT brBandung, 2026-12-02, TRANSFER): 10 SaltBread (180k, HPP 90k) + 5 BoxA (200k, HPP 100k; each BoxA has 2 SaltBread + 1 ChocoBun -> 10 SaltBread + 5 ChocoBun)
            const { rows: [s1] } = await client.query(
                `INSERT INTO public.sales (entry_mode, channel_id, branch_id, transaction_date, timing_basis, payment_method, total_amount, status, created_by)
                 VALUES ('OWNER_BACKOFFICE', $1, $2, '2026-12-02', 'DATE_ONLY', 'TRANSFER', 380000.00, 'POSTED', $3) RETURNING id`,
                [chConsignId, brBandungId, ownerId]
            );
            created.sales.push(s1.id);
            await client.query(
                `INSERT INTO public.sale_items (sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total, hpp_basis)
                 VALUES ($1, $2, 10, 18000.00, 9000.00, 180000.00, 90000.00, 'CURRENT')`,
                [s1.id, prodSaltId]
            );
            const { rows: [si1Box] } = await client.query(
                `INSERT INTO public.sale_items (sale_id, snackbox_id, snackbox_version_id, composition_basis, quantity, unit_price, unit_hpp, packaging_cost_per_package, subtotal, hpp_total, hpp_basis)
                 VALUES ($1, $2, $3, 'CURRENT', 5, 40000.00, 20000.00, 2000.00, 200000.00, 100000.00, 'CURRENT') RETURNING id`,
                [s1.id, sbAId, sbVer.id]
            );
            await client.query(
                `INSERT INTO public.sale_item_components (sale_item_id, product_id, quantity_per_package, unit_hpp, hpp_basis)
                 VALUES ($1, $2, 2, 9000.00, 'CURRENT'), ($1, $3, 1, 7500.00, 'CURRENT')`,
                [si1Box.id, prodSaltId, prodChocoId]
            );

            // Sale 2 (EVENT period1, 2026-12-08, QRIS): 4 ChocoBun (60k, HPP 30k)
            const { rows: [s2] } = await client.query(
                `INSERT INTO public.sales (entry_mode, channel_id, period_id, transaction_date, timing_basis, payment_method, total_amount, status, created_by)
                 VALUES ('OWNER_BACKOFFICE', $1, $2, '2026-12-08', 'DATE_ONLY', 'QRIS', 60000.00, 'POSTED', $3) RETURNING id`,
                [chEventId, period1Id, ownerId]
            );
            created.sales.push(s2.id);
            await client.query(
                `INSERT INTO public.sale_items (sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total, hpp_basis)
                 VALUES ($1, $2, 4, 15000.00, 7500.00, 60000.00, 30000.00, 'CURRENT')`,
                [s2.id, prodChocoId]
            );

            // Sale 3 (EVENT period1, 2026-12-10, TUNAI): 2 SaltBread (40k, HPP 20k) -> gives active_days = 2 for period1
            const { rows: [s3] } = await client.query(
                `INSERT INTO public.sales (entry_mode, channel_id, period_id, transaction_date, timing_basis, payment_method, total_amount, status, created_by)
                 VALUES ('OWNER_BACKOFFICE', $1, $2, '2026-12-10', 'DATE_ONLY', 'TUNAI', 40000.00, 'POSTED', $3) RETURNING id`,
                [chEventId, period1Id, ownerId]
            );
            created.sales.push(s3.id);
            await client.query(
                `INSERT INTO public.sale_items (sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total, hpp_basis)
                 VALUES ($1, $2, 2, 20000.00, 10000.00, 40000.00, 20000.00, 'CURRENT')`,
                [s3.id, prodSaltId]
            );

            // Sale 4 (VOID sale on 2026-12-05 -> MUST be excluded!)
            const { rows: [sVoid] } = await client.query(
                `INSERT INTO public.sales (entry_mode, channel_id, branch_id, transaction_date, timing_basis, payment_method, total_amount, status, created_by, voided_by, voided_at, void_reason)
                 VALUES ('OWNER_BACKOFFICE', $1, $2, '2026-12-05', 'DATE_ONLY', 'TUNAI', 999000.00, 'VOID', $3, $3, now(), 'Batal uji') RETURNING id`,
                [chConsignId, brDepokId, ownerId]
            );
            created.sales.push(sVoid.id);
            await client.query(
                `INSERT INTO public.sale_items (sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total, hpp_basis)
                 VALUES ($1, $2, 50, 19980.00, 9000.00, 999000.00, 450000.00, 'CURRENT')`,
                [sVoid.id, prodSaltId]
            );

            // Sale 5 (Comparison period 2026-11-20, CONSIGNMENT brDepok): 10 SaltBread (240k, HPP 120k)
            const { rows: [sPrev] } = await client.query(
                `INSERT INTO public.sales (entry_mode, channel_id, branch_id, transaction_date, timing_basis, payment_method, total_amount, status, created_by)
                 VALUES ('OWNER_BACKOFFICE', $1, $2, '2026-11-20', 'DATE_ONLY', 'TRANSFER', 240000.00, 'POSTED', $3) RETURNING id`,
                [chConsignId, brDepokId, ownerId]
            );
            created.sales.push(sPrev.id);
            await client.query(
                `INSERT INTO public.sale_items (sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total, hpp_basis)
                 VALUES ($1, $2, 10, 24000.00, 12000.00, 240000.00, 120000.00, 'CURRENT')`,
                [sPrev.id, prodSaltId]
            );

            // Non-sale income (MUST be excluded from dashboard total_income!)
            const { rows: [incCat] } = await client.query(
                `INSERT INTO public.income_categories (name, income_class, is_active) VALUES ($1, 'CAPITAL', true) RETURNING id`,
                [`${TEST_PREFIX}_Modal`]
            );
            created.incomeCategories.push(incCat.id);
            const { rows: [inc] } = await client.query(
                `INSERT INTO public.incomes (category_id, transaction_date, amount, payment_method, status, created_by)
                 VALUES ($1, '2026-12-03', 5000000.00, 'TRANSFER', 'POSTED', $2) RETURNING id`,
                [incCat.id, ownerId]
            );
            created.incomes.push(inc.id);

            // 5. Expenses (OPERATING_EXPENSE + COGS_PURCHASE + NULL)
            const { rows: [ecOp] } = await client.query(
                `INSERT INTO public.expense_categories (name, is_active, report_treatment) VALUES ($1, true, 'OPERATING_EXPENSE') RETURNING id`,
                [`${TEST_PREFIX}_Listrik`]
            );
            const { rows: [ecCogs] } = await client.query(
                `INSERT INTO public.expense_categories (name, is_active, report_treatment) VALUES ($1, true, 'COGS_PURCHASE') RETURNING id`,
                [`${TEST_PREFIX}_Tepung`]
            );
            const { rows: [ecNull] } = await client.query(
                `INSERT INTO public.expense_categories (name, is_active, report_treatment) VALUES ($1, true, NULL) RETURNING id`,
                [`${TEST_PREFIX}_Lainnya`]
            );
            expCatOpId = ecOp.id;
            expCatCogsId = ecCogs.id;
            expCatNullId = ecNull.id;
            created.expenseCategories.push(expCatOpId, expCatCogsId, expCatNullId);

            // Current period expenses: 50k OPERATING_EXPENSE (GENERAL), 80k COGS_PURCHASE (CONSIGNMENT brBandung), 20k NULL (EVENT period1) -> total_expense = 150k, operating_expense = 50k
            const { rows: [e1] } = await client.query(
                `INSERT INTO public.expenses (category_id, transaction_date, amount, payment_method, description, status, created_by)
                 VALUES ($1, '2026-12-03', 50000.00, 'TRANSFER', 'Token listrik', 'POSTED', $2) RETURNING id`,
                [expCatOpId, ownerId]
            );
            const { rows: [e2] } = await client.query(
                `INSERT INTO public.expenses (category_id, transaction_date, amount, payment_method, description, branch_id, status, created_by)
                 VALUES ($1, '2026-12-04', 80000.00, 'TUNAI', 'Belanja tepung', $2, 'POSTED', $3) RETURNING id`,
                [expCatCogsId, brBandungId, ownerId]
            );
            const { rows: [e3] } = await client.query(
                `INSERT INTO public.expenses (category_id, transaction_date, amount, payment_method, description, period_id, status, created_by)
                 VALUES ($1, '2026-12-08', 20000.00, 'QRIS', 'Parkir bazar', $2, 'POSTED', $3) RETURNING id`,
                [expCatNullId, period1Id, ownerId]
            );
            // Comparison period expense: 100k OPERATING_EXPENSE
            const { rows: [ePrev] } = await client.query(
                `INSERT INTO public.expenses (category_id, transaction_date, amount, payment_method, description, status, created_by)
                 VALUES ($1, '2026-11-21', 100000.00, 'TRANSFER', 'Listrik Nov', 'POSTED', $2) RETURNING id`,
                [expCatOpId, ownerId]
            );
            created.expenses.push(e1.id, e2.id, e3.id, ePrev.id);

            // 6. Feedbacks (event + normalized ig/wa/landing page + deleted)
            const { rows: [fl] } = await client.query(
                `INSERT INTO public.feedback_links (period_id, public_code, created_by)
                 VALUES ($1, $2, $3) RETURNING id`,
                [period1Id, `CODE_${Date.now()}`, ownerId]
            );
            created.feedbackLinks.push(fl.id);

            const fbInputs = [
                [fl.id, period1Id, 'Rina', 5, 'Enak banget di bazar!', 'QR Booth', 'PUBLISHED', null, '2026-12-08T05:00:00Z'],
                [null, null, 'Budi', 3, 'Antrean agak lama', '  ig ', 'PENDING', null, '2026-12-09T05:00:00Z'],
                [null, null, 'Siti', 4, 'Mantap', 'Landing Page', 'HIDDEN', null, '2026-12-10T05:00:00Z'],
                [null, null, 'DeletedUser', 1, 'Dihapus', 'wa', 'HIDDEN', '2026-12-11T00:00:00Z', '2026-12-10T06:00:00Z'],
            ];
            for (const row of fbInputs) {
                const { rows: [fb] } = await client.query(
                    `INSERT INTO public.feedbacks (feedback_link_id, period_id, customer_name, rating, review, source_text, publication_status, deleted_at, submitted_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7::public.feedback_publication, $8, $9) RETURNING id`,
                    row
                );
                created.feedbacks.push(fb.id);
            }

            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
    });

    after(async () => {
        if (closeServer) {
            await closeServer();
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            if (created.feedbacks.length) {
                await client.query('DELETE FROM public.feedbacks WHERE id = ANY($1::uuid[])', [created.feedbacks]);
            }
            if (created.feedbackLinks.length) {
                await client.query('DELETE FROM public.feedback_links WHERE id = ANY($1::uuid[])', [created.feedbackLinks]);
            }
            if (created.expenses.length) {
                await client.query('DELETE FROM public.expenses WHERE id = ANY($1::uuid[])', [created.expenses]);
            }
            if (created.expenseCategories.length) {
                await client.query('DELETE FROM public.expense_categories WHERE id = ANY($1::uuid[])', [created.expenseCategories]);
            }
            if (created.incomes.length) {
                await client.query('DELETE FROM public.incomes WHERE id = ANY($1::uuid[])', [created.incomes]);
            }
            if (created.incomeCategories.length) {
                await client.query('DELETE FROM public.income_categories WHERE id = ANY($1::uuid[])', [created.incomeCategories]);
            }
            if (created.sales.length) {
                await client.query(
                    `DELETE FROM public.sale_item_components WHERE sale_item_id IN (SELECT id FROM public.sale_items WHERE sale_id = ANY($1::uuid[]))`,
                    [created.sales]
                );
                await client.query('DELETE FROM public.sale_items WHERE sale_id = ANY($1::uuid[])', [created.sales]);
                await client.query('DELETE FROM public.sales WHERE id = ANY($1::uuid[])', [created.sales]);
            }
            if (created.periods.length) {
                await client.query('DELETE FROM public.event_periods WHERE id = ANY($1::uuid[])', [created.periods]);
            }
            if (created.events.length) {
                await client.query('DELETE FROM public.events WHERE id = ANY($1::uuid[])', [created.events]);
            }
            if (created.branches.length) {
                await client.query('DELETE FROM public.consignment_branches WHERE id = ANY($1::uuid[])', [created.branches]);
            }
            if (created.partners.length) {
                await client.query('DELETE FROM public.consignment_partners WHERE id = ANY($1::uuid[])', [created.partners]);
            }
            if (created.channels.length) {
                await client.query('DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])', [created.channels]);
            }
            if (created.snackboxes.length) {
                await client.query('DELETE FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])', [created.snackboxes]);
                await client.query('DELETE FROM public.snackboxes WHERE id = ANY($1::uuid[])', [created.snackboxes]);
            }
            if (created.products.length) {
                await client.query('DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])', [created.products]);
                await client.query('DELETE FROM public.products WHERE id = ANY($1::uuid[])', [created.products]);
            }
            if (created.productCategories.length) {
                await client.query('DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])', [created.productCategories]);
            }
            if (created.users.length) {
                await client.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [created.users]);
                await client.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [created.users]);
            }
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
    });

    it('enforces SUPERADMIN-only RBAC and no-store headers across all 5 endpoints', async () => {
        const endpoints = [
            '/api/v1/reports/dashboard-overview?period=all',
            '/api/v1/reports/dashboard-overview/drilldown/finance?section=income&period=all',
            '/api/v1/reports/dashboard-overview/drilldown/products?period=all',
            `/api/v1/reports/dashboard-overview/drilldown/price-history/${prodSaltId}?period=all`,
            '/api/v1/reports/dashboard-overview/drilldown/feedback?period=all',
        ];

        for (const ep of endpoints) {
            const unauth = await apiGet(ep, null);
            assert.equal(unauth.status, 401, `Expected 401 for unauth on ${ep}`);

            const admin = await apiGet(ep, adminCookie);
            assert.equal(admin.status, 403, `Expected 403 for ADMIN on ${ep}`);

            const spg = await apiGet(ep, spgCookie);
            assert.equal(spg.status, 403, `Expected 403 for SPG on ${ep}`);

            const owner = await apiGet(ep, ownerCookie);
            assert.equal(owner.status, 200, `Expected 200 for SUPERADMIN on ${ep}`);
            assert.match(owner.headers.get('cache-control') || '', /no-store/i);
        }
    });

    it('returns 400 on invalid queries and 404 on unknown productId', async () => {
        assert.equal((await apiGet('/api/v1/reports/dashboard-overview?period=year')).status, 400);
        assert.equal(
            (await apiGet('/api/v1/reports/dashboard-overview?period=custom&from_date=2026-12-14&to_date=2026-12-01')).status,
            400
        );
        assert.equal((await apiGet('/api/v1/reports/dashboard-overview?period=all&extra=1')).status, 400);
        assert.equal((await apiGet('/api/v1/reports/dashboard-overview/drilldown/finance')).status, 400);
        assert.equal((await apiGet('/api/v1/reports/dashboard-overview/drilldown/price-history/not-a-uuid')).status, 400);
        assert.equal(
            (await apiGet('/api/v1/reports/dashboard-overview/drilldown/price-history/00000000-0000-4000-8000-000000000000')).status,
            404
        );
    });

    it('reconciles KPIs, anti-double-counting, Pareto, price changes, and feedback on custom range', async () => {
        const res = await apiGet(
            '/api/v1/reports/dashboard-overview?period=custom&from_date=2026-12-01&to_date=2026-12-14&trend_granularity=week'
        );
        assert.equal(res.status, 200);
        const { data } = res.body;

        // Current sales: 380k + 60k + 40k = 480k (VOID 999k & CAPITAL income 5M excluded!)
        // Current HPP: 190k + 30k + 20k = 240k -> gross_profit = 240k, gross_margin_pct = 50.0
        // Current expenses: 50k (OP) + 80k (COGS) + 20k (NULL) = 150k -> net_cashflow = 330k
        // Operating profit: 240k - 50k = 190k (COGS 80k & NULL 20k NOT deducted!)
        const cf = data.kpi_groups.finance.cashflow;
        assert.equal(cf.total_income, '480000.00');
        assert.equal(cf.total_expense, '150000.00');
        assert.equal(cf.net_cashflow, '330000.00');
        assert.equal(cf.active_transactions, 3);
        assert.equal(cf.income_delta_pct, 100); // 480k vs 240k
        assert.equal(cf.expense_delta_pct, 50); // 150k vs 100k

        const op = data.kpi_groups.finance.operating_profit;
        assert.equal(op.total_hpp, '240000.00');
        assert.equal(op.estimated_gross_profit, '240000.00');
        assert.equal(op.gross_margin_pct, 50);
        assert.equal(op.operating_expense, '50000.00');
        assert.equal(op.estimated_operating_profit, '190000.00');
        assert.equal(op.unclassified_expense_count, 1);
        assert.equal(op.unclassified_expense_amount, '20000.00');

        // Product real units: SaltBread = 10 + 2 (standalone) + 10 (snackbox) = 22; ChocoBun = 4 (standalone) + 5 (snackbox) = 9
        const pv = data.kpi_groups.product_and_snackbox.product_volume;
        assert.equal(pv.standalone_units, 16);
        assert.equal(pv.snackbox_component_units, 15);
        assert.equal(pv.total_real_units, 31);
        assert.equal(pv.top_product.product_id, prodSaltId);
        assert.equal(pv.top_product.real_units, 22);

        // Snackbox volume
        const sv = data.kpi_groups.product_and_snackbox.snackbox_volume;
        assert.equal(sv.total_packages_sold, 5);
        assert.equal(sv.top_snackbox.snackbox_id, sbAId);
        assert.equal(data.snackbox_performance.total_revenue, '200000.00');
        assert.equal(data.snackbox_performance.items[0].gross_margin_pct, 50);

        // Trend buckets zero-filled (2026-12-01..2026-12-14 spans W49, W50, W51)
        assert.equal(data.income_expense_trend.series.length, 3);
        assert.equal(data.income_expense_trend.series[2].income, '0.00');

        // Recent price changes: ONLY prodSaltId (active + real change), NOT prodChocoId (initial only), NOT prodInactiveId (inactive)
        assert.equal(data.recent_price_changes.items.length, 1);
        assert.equal(data.recent_price_changes.items[0].product_id, prodSaltId);
        assert.equal(data.recent_price_changes.items[0].old_retail_price, '18000.00');
        assert.equal(data.recent_price_changes.items[0].new_retail_price, '20000.00');
        assert.equal(data.recent_price_changes.items[0].hpp_change_pct, 20);

        // Customer feedback: 3 active (PUBLISHED, PENDING, HIDDEN), 1 deleted excluded; avg = (5+3+4)/3 = 4.0
        assert.equal(data.kpi_groups.customer_satisfaction.total_reviews, 3);
        assert.equal(data.kpi_groups.customer_satisfaction.average_rating, 4);
        assert.equal(data.kpi_groups.customer_satisfaction.low_rating_count, 1);
        assert.deepEqual(
            data.customer_feedback.sources.table_rows.map((r) => r.source_label).sort(),
            ['Event', 'Instagram', 'Website']
        );
    });

    it('returns null deltas for period=all and zero-division-safe nulls on empty period', async () => {
        const allRes = await apiGet('/api/v1/reports/dashboard-overview?period=all');
        assert.equal(allRes.status, 200);
        assert.equal(allRes.body.data.meta.comparison_range, null);
        assert.equal(allRes.body.data.kpi_groups.finance.cashflow.income_delta_pct, null);
        assert.equal(allRes.body.data.kpi_groups.customer_satisfaction.delta_points, null);

        const emptyRes = await apiGet(
            '/api/v1/reports/dashboard-overview?period=custom&from_date=2025-01-01&to_date=2025-01-07'
        );
        assert.equal(emptyRes.status, 200);
        const d = emptyRes.body.data;
        assert.equal(d.kpi_groups.finance.operating_profit.gross_margin_pct, null);
        assert.equal(d.kpi_groups.product_and_snackbox.product_volume.top_product, null);
        assert.equal(d.kpi_groups.product_and_snackbox.snackbox_volume.top_snackbox, null);
        assert.equal(d.kpi_groups.customer_satisfaction.average_rating, null);
        assert.deepEqual(d.product_pareto.items, []);
    });

    it('serves all 4 drill-down endpoints accurately (finance, products+snackbox join, price-history fallback, feedback)', async () => {
        const rangeQ = 'period=custom&from_date=2026-12-01&to_date=2026-12-14';

        // 1A: Finance income EVENT (active_days = 2, revenue = 100k -> avg_daily_revenue = 50k)
        const finEv = await apiGet(`/api/v1/reports/dashboard-overview/drilldown/finance?${rangeQ}&section=income&channel_kind=EVENT`);
        assert.equal(finEv.status, 200);
        assert.equal(finEv.body.data.items.length, 1);
        assert.equal(finEv.body.data.items[0].period_id, period1Id);
        assert.equal(finEv.body.data.items[0].active_days, 2);
        assert.equal(finEv.body.data.items[0].avg_daily_revenue, '50000.00');
        assert.equal(finEv.body.data.items[0].payment_mix.QRIS, '60000.00');
        assert.equal(finEv.body.data.items[0].payment_mix.TUNAI, '40000.00');

        // 1B: Finance expense ALL & EVENT (verify exact WIB transaction_date without -1 day shift)
        const finExp = await apiGet(`/api/v1/reports/dashboard-overview/drilldown/finance?${rangeQ}&section=expense&scope_type=ALL`);
        assert.equal(finExp.status, 200);
        assert.equal(finExp.body.data.scope_breakdown.length, 3);
        assert.equal(finExp.body.data.top_transactions[0].amount, '80000.00');
        assert.equal(finExp.body.data.top_transactions[0].transaction_date, '2026-12-04');

        // 2A: Products drilldown filtered by CONSIGNMENT + brBandungId MUST include snackbox components from brBandung only!
        const prodDd = await apiGet(
            `/api/v1/reports/dashboard-overview/drilldown/products?${rangeQ}&channel_kind=CONSIGNMENT&branch_id=${brBandungId}&limit=5`
        );
        assert.equal(prodDd.status, 200);
        assert.equal(prodDd.body.data.total_scope_units, 25); // 10 standalone + 10 sb SaltBread + 5 sb ChocoBun
        assert.equal(prodDd.body.data.items[0].product_id, prodSaltId);
        assert.equal(prodDd.body.data.items[0].standalone_units, 10);
        assert.equal(prodDd.body.data.items[0].snackbox_component_units, 10);
        assert.equal(prodDd.body.data.items[0].real_units, 20);

        // 2B: Price history fallback (in 2026-12-01..2026-12-14 only 1 entry exists -> falls back to all 2 entries!)
        const phDd = await apiGet(
            `/api/v1/reports/dashboard-overview/drilldown/price-history/${prodSaltId}?${rangeQ}`
        );
        assert.equal(phDd.status, 200);
        assert.equal(phDd.body.data.history.length, 2);
        assert.equal(phDd.body.data.history[0].retail_price, '18000.00');
        assert.equal(phDd.body.data.history[1].retail_price, '20000.00');

        // 3A & 3B: Feedback drilldown (event mode + source_label=Instagram + rating_filter=low)
        const fbEv = await apiGet(
            `/api/v1/reports/dashboard-overview/drilldown/feedback?${rangeQ}&view_mode=event&rating_filter=low&source_label=Instagram&limit=5`
        );
        assert.equal(fbEv.status, 200);
        assert.equal(fbEv.body.data.comparison_bars.length, 1);
        assert.equal(fbEv.body.data.comparison_bars[0].key, period1Id);
        assert.equal(fbEv.body.data.reviews.length, 1);
        assert.equal(fbEv.body.data.reviews[0].customer_name, 'Budi');
        assert.equal(fbEv.body.data.reviews[0].source_label, 'Instagram');
    });
});
