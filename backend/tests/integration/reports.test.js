const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_rep_${Date.now()}`;

function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function waitWithTimeout(promise, timeoutMs, label) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`Timeout (${timeoutMs}ms) menunggu ${label}`));
        }, timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timer);
    });
}

function createRacePool(applicationName) {
    const racePool = new Pool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_DATABASE,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        ssl: process.env.DB_SSL === 'true',
        connectionTimeoutMillis: 5000,
        query_timeout: 5000,
        statement_timeout: 5000,
        idle_in_transaction_session_timeout: 5000,
        application_name: applicationName,
    });
    racePool.on('error', () => {});
    return racePool;
}

async function confirmTerminateRaceBackends(applicationName) {
    const { rows } = await waitWithTimeout(
        pool.query(
            `SELECT pid, pg_terminate_backend(pid, 3000) AS terminated
             FROM pg_stat_activity
             WHERE application_name = $1
               AND pid <> pg_backend_pid()`,
            [applicationName]
        ),
        5000,
        `terminasi koneksi PostgreSQL ${applicationName}`
    );
    const unclosed = rows.filter((row) => !row.terminated);
    if (unclosed.length > 0) {
        throw new Error(
            `Masih ada backend PostgreSQL ${applicationName} yang gagal diterminasi: ${unclosed
                .map((r) => r.pid)
                .join(', ')}`
        );
    }
}

describe('Slice 19 Integration: Owner Financial & Operational Reports Reconciliation', () => {
    let baseUrl;
    let closeMainServer;
    let authConfig;

    let ownerId;
    let ownerCookie;
    let mustChangeOwnerCookie;
    let adminCookie;
    let spgCookie;

    const createdUserIds = [];
    const createdProductCategoryIds = [];
    const createdProductIds = [];
    const createdSnackboxIds = [];
    const createdSnackboxVersionIds = [];
    const createdChannelIds = [];
    const createdPartnerIds = [];
    const createdBranchIds = [];
    const createdEventIds = [];
    const createdPeriodIds = [];
    const createdDailyStockIds = [];
    const createdDeliveryIds = [];
    const createdDeliveryItemIds = [];
    const createdStockHistoryIds = [];
    const createdSaleIds = [];
    const createdSaleItemIds = [];
    const createdSaleItemComponentIds = [];
    const createdIncomeCategoryIds = [];
    const createdIncomeIds = [];
    const createdExpenseCategoryIds = [];
    const createdExpenseIds = [];

    let chEventId;
    let chConsignId;
    let chOnlineId;
    let partner1Id;
    let partner2Id;
    let br1aId;
    let br1bId;
    let br2aId;
    let event1Id;
    let period1Id;
    let catCakeId;
    let catBreadId;
    let pCakeId;
    let pBreadId;
    let pCompOnlyId;
    let sbBoxId;

    async function createUserAndSession(role, suffix, { mustChangePassword = false } = {}) {
        const passwordHash = await hashPassword('Password123!');
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${username}@example.test`;
        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (username, email, password, full_name, phone_number, address, role, is_active, must_change_password)
             VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Bakery Test', $5::public.user_role, true, $6)
             RETURNING id, username, role`,
            [username, email, passwordHash, `User ${suffix}`, role, mustChangePassword]
        );
        createdUserIds.push(user.id);

        const rawToken = generateToken();
        await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '1 day')`,
            [user.id, hashToken(rawToken)]
        );

        return {
            user,
            cookie: `${authConfig.sessionCookieName}=${rawToken}`,
        };
    }

    before(async () => {
        authConfig = loadAuthConfig();
        const started = await startTestServer(appModule);
        baseUrl = started.baseUrl;
        closeMainServer = started.close;

        const owner = await createUserAndSession('SUPERADMIN', 'owner');
        const mcpOwner = await createUserAndSession('SUPERADMIN', 'mcp_owner', {
            mustChangePassword: true,
        });
        const admin = await createUserAndSession('ADMIN', 'admin');
        const spg = await createUserAndSession('SPG', 'spg');
        ownerId = owner.user.id;
        ownerCookie = owner.cookie;
        mustChangeOwnerCookie = mcpOwner.cookie;
        adminCookie = admin.cookie;
        spgCookie = spg.cookie;

        // Seed master & transactional data inside clean transactions (trigger actor_id set)
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query(`SELECT set_config('app.current_actor_id', $1, true)`, [ownerId]);

            // 1. Product categories & products
            const { rows: [catCake] } = await client.query(
                `INSERT INTO public.product_categories (name, is_active) VALUES ($1, true) RETURNING id`,
                [`${TEST_PREFIX}_Cake`]
            );
            const { rows: [catBread] } = await client.query(
                `INSERT INTO public.product_categories (name, is_active) VALUES ($1, true) RETURNING id`,
                [`${TEST_PREFIX}_Bread`]
            );
            catCakeId = catCake.id;
            catBreadId = catBread.id;
            createdProductCategoryIds.push(catCakeId, catBreadId);

            const { rows: [pCake] } = await client.query(
                `INSERT INTO public.products (product_category_id, name, retail_price, hpp, is_active, can_sell_individually)
                 VALUES ($1, $2, 10000.33, 4000.11, true, true) RETURNING id`,
                [catCakeId, `${TEST_PREFIX}_KueLapis`]
            );
            const { rows: [pBread] } = await client.query(
                `INSERT INTO public.products (product_category_id, name, retail_price, hpp, is_active, can_sell_individually)
                 VALUES ($1, $2, 5000.67, 2000.22, true, true) RETURNING id`,
                [catBreadId, `${TEST_PREFIX}_RotiManis`]
            );
            const { rows: [pCompOnly] } = await client.query(
                `INSERT INTO public.products (product_category_id, name, retail_price, hpp, is_active, can_sell_individually)
                 VALUES ($1, $2, 3000.00, 1200.50, true, false) RETURNING id`,
                [catCakeId, `${TEST_PREFIX}_MiniTartPaket`]
            );
            pCakeId = pCake.id;
            pBreadId = pBread.id;
            pCompOnlyId = pCompOnly.id;
            createdProductIds.push(pCakeId, pBreadId, pCompOnlyId);

            // 2. Snackbox + version
            const { rows: [sb] } = await client.query(
                `INSERT INTO public.snackboxes (name, packaging_cost, is_active)
                 VALUES ($1, 1500.00, true) RETURNING id`,
                [`${TEST_PREFIX}_BoxA`]
            );
            sbBoxId = sb.id;
            createdSnackboxIds.push(sbBoxId);

            await client.query(
                `INSERT INTO public.snackbox_items (snackbox_id, product_id, quantity)
                 VALUES ($1, $2, 2), ($1, $3, 1)`,
                [sbBoxId, pBreadId, pCompOnlyId]
            );
            const { rows: [sbVer] } = await client.query(
                `INSERT INTO public.snackbox_versions (snackbox_id, packaging_cost, effective_at, changed_by)
                 VALUES ($1, 1500.00, '2026-10-01T00:00:00Z', $2) RETURNING id`,
                [sbBoxId, ownerId]
            );
            createdSnackboxVersionIds.push(sbVer.id);
            await client.query(
                `INSERT INTO public.snackbox_version_items (snackbox_version_id, product_id, quantity)
                 VALUES ($1, $2, 2), ($1, $3, 1)`,
                [sbVer.id, pBreadId, pCompOnlyId]
            );

            // 3. Channels, Partners, Branches, Events, Periods
            const { rows: [cE] } = await client.query(
                `INSERT INTO public.sales_channels (name, channel_kind) VALUES ($1, 'EVENT'::public.channel_kind) RETURNING id`,
                [`${TEST_PREFIX}_ChEvent`]
            );
            const { rows: [cC] } = await client.query(
                `INSERT INTO public.sales_channels (name, channel_kind) VALUES ($1, 'CONSIGNMENT'::public.channel_kind) RETURNING id`,
                [`${TEST_PREFIX}_ChConsign`]
            );
            const { rows: [cO] } = await client.query(
                `INSERT INTO public.sales_channels (name, channel_kind) VALUES ($1, 'ONLINE'::public.channel_kind) RETURNING id`,
                [`${TEST_PREFIX}_ChOnline`]
            );
            chEventId = cE.id;
            chConsignId = cC.id;
            chOnlineId = cO.id;
            createdChannelIds.push(chEventId, chConsignId, chOnlineId);

            const { rows: [pt1] } = await client.query(
                `INSERT INTO public.consignment_partners (name) VALUES ($1) RETURNING id`,
                [`${TEST_PREFIX}_PartnerA`]
            );
            const { rows: [pt2] } = await client.query(
                `INSERT INTO public.consignment_partners (name) VALUES ($1) RETURNING id`,
                [`${TEST_PREFIX}_PartnerB`]
            );
            partner1Id = pt1.id;
            partner2Id = pt2.id;
            createdPartnerIds.push(partner1Id, partner2Id);

            const { rows: [b1a] } = await client.query(
                `INSERT INTO public.consignment_branches (partner_id, name, city, branch_code)
                 VALUES ($1, $2, 'Jakarta', 'BR1A') RETURNING id`,
                [partner1Id, `${TEST_PREFIX}_Cabang1A`]
            );
            const { rows: [b1b] } = await client.query(
                `INSERT INTO public.consignment_branches (partner_id, name, city, branch_code)
                 VALUES ($1, $2, 'Depok', 'BR1B') RETURNING id`,
                [partner1Id, `${TEST_PREFIX}_Cabang1B`]
            );
            const { rows: [b2a] } = await client.query(
                `INSERT INTO public.consignment_branches (partner_id, name, city, branch_code)
                 VALUES ($1, $2, 'Bekasi', 'BR2A') RETURNING id`,
                [partner2Id, `${TEST_PREFIX}_Cabang2A`]
            );
            br1aId = b1a.id;
            br1bId = b1b.id;
            br2aId = b2a.id;
            createdBranchIds.push(br1aId, br1bId, br2aId);

            const { rows: [ev] } = await client.query(
                `INSERT INTO public.events (name) VALUES ($1) RETURNING id`,
                [`${TEST_PREFIX}_ExpoNov`]
            );
            event1Id = ev.id;
            createdEventIds.push(event1Id);

            const { rows: [per] } = await client.query(
                `INSERT INTO public.event_periods (event_id, starts_at, ends_at, location)
                 VALUES ($1, '2026-11-10T00:00:00+07:00', '2026-11-12T00:00:00+07:00', 'Hall A') RETURNING id`,
                [event1Id]
            );
            period1Id = per.id;
            createdPeriodIds.push(period1Id);

            // 4. Event Daily Stocks + Deliveries + History
            const { rows: [eds1] } = await client.query(
                `INSERT INTO public.event_daily_stocks (period_id, stock_date, product_id, initial_stock, real_time_stock)
                 VALUES ($1, '2026-11-10', $2, 10, 3) RETURNING id`,
                [period1Id, pCakeId]
            );
            const { rows: [eds2] } = await client.query(
                `INSERT INTO public.event_daily_stocks (period_id, stock_date, product_id, initial_stock, real_time_stock)
                 VALUES ($1, '2026-11-11', $2, 6, 1) RETURNING id`,
                [period1Id, pCakeId]
            );
            const { rows: [eds3] } = await client.query(
                `INSERT INTO public.event_daily_stocks (period_id, stock_date, product_id, initial_stock, real_time_stock)
                 VALUES ($1, '2026-11-11', $2, 4, 2) RETURNING id`,
                [period1Id, pBreadId]
            );
            createdDailyStockIds.push(eds1.id, eds2.id, eds3.id);

            const { rows: [del1] } = await client.query(
                `INSERT INTO public.stock_deliveries (period_id, sent_by, sent_at)
                 VALUES ($1, $2, '2026-11-10T01:00:00Z') RETURNING id`,
                [period1Id, ownerId]
            );
            const { rows: [del2] } = await client.query(
                `INSERT INTO public.stock_deliveries (period_id, sent_by, sent_at)
                 VALUES ($1, $2, '2026-11-10T01:30:00Z') RETURNING id`,
                [period1Id, ownerId]
            );
            const { rows: [del3] } = await client.query(
                `INSERT INTO public.stock_deliveries (period_id, sent_by, sent_at)
                 VALUES ($1, $2, '2026-11-11T01:00:00Z') RETURNING id`,
                [period1Id, ownerId]
            );
            createdDeliveryIds.push(del1.id, del2.id, del3.id);

            const { rows: diRows } = await client.query(
                `INSERT INTO public.stock_delivery_items (
                    delivery_id, daily_stock_id, quantity, status,
                    review_note, received_on, received_at, confirmed_by, confirmed_at,
                    cancelled_by, cancelled_at, cancel_reason
                 ) VALUES
                    ($1, $4, 5, 'RECEIVED', NULL, '2026-11-10', '2026-11-10T02:00:00Z', $7, '2026-11-10T02:00:00Z', NULL, NULL, NULL),
                    ($2, $4, 2, 'IN_TRANSIT', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
                    ($3, $4, 1, 'CANCELLED', NULL, NULL, NULL, NULL, NULL, $7, '2026-11-10T02:05:00Z', 'Batal test'),
                    ($1, $5, 2, 'RECEIVED', NULL, '2026-11-11', '2026-11-11T02:00:00Z', $7, '2026-11-11T02:00:00Z', NULL, NULL, NULL),
                    ($2, $5, 3, 'NEEDS_REVIEW', 'Selisih qty', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
                    ($1, $6, 4, 'RECEIVED', NULL, '2026-11-11', '2026-11-11T02:10:00Z', $7, '2026-11-11T02:10:00Z', NULL, NULL, NULL)
                 RETURNING id`,
                [del1.id, del2.id, del3.id, eds1.id, eds2.id, eds3.id, ownerId]
            );
            createdDeliveryItemIds.push(...diRows.map((r) => r.id));

            const { rows: [shCorr] } = await client.query(
                `INSERT INTO public.stock_history (daily_stock_id, action, initial_before, initial_after, available_before, available_after, actor_id, reason, occurred_at, operation_key)
                 VALUES ($1, 'STOCK_CORRECTION', 10, 10, 2, 3, $2, 'Penyesuaian hitung fisik', '2026-11-10T08:00:00Z', $3)
                 RETURNING id`,
                [eds1.id, ownerId, `${TEST_PREFIX}_corr_1`]
            );
            createdStockHistoryIds.push(shCorr.id);

            // 5. Sales (8 transactions across EVENT, CONSIGNMENT, ONLINE, POSTED + VOID + out-of-range)
            const insertSale = async ({
                entryMode,
                channelId,
                branchId = null,
                periodId = null,
                txDate,
                txAt = null,
                timingBasis = 'DATE_ONLY',
                paymentMethod,
                totalAmount,
                status = 'POSTED',
            }) => {
                const { rows: [sale] } = await client.query(
                    `INSERT INTO public.sales (
                        entry_mode, channel_id, branch_id, period_id,
                        transaction_date, transaction_at, timing_basis, payment_method,
                        total_amount, status, created_by, voided_by, voided_at, void_reason
                     ) VALUES (
                        $1, $2, $3, $4, $5::date, $6, $7::public.timing_basis, $8::public.payment_method,
                        $9, $10::public.financial_status, $11, $12, $13, $14
                     ) RETURNING id`,
                    [
                        entryMode,
                        channelId,
                        branchId,
                        periodId,
                        txDate,
                        txAt,
                        timingBasis,
                        paymentMethod,
                        totalAmount,
                        status,
                        ownerId,
                        status === 'VOID' ? ownerId : null,
                        status === 'VOID' ? '2026-11-11T10:00:00Z' : null,
                        status === 'VOID' ? 'Salah input test' : null,
                    ]
                );
                createdSaleIds.push(sale.id);
                return sale.id;
            };

            const insertProductSaleItem = async ({
                saleId,
                productId,
                qty,
                unitPrice,
                unitHpp,
                subtotal,
                hppTotal,
            }) => {
                const { rows: [si] } = await client.query(
                    `INSERT INTO public.sale_items (
                        sale_id, product_id, quantity, unit_price, unit_hpp,
                        packaging_cost_per_package, subtotal, hpp_total, hpp_basis
                     ) VALUES ($1, $2, $3, $4, $5, 0, $6, $7, 'EXACT') RETURNING id`,
                    [saleId, productId, qty, unitPrice, unitHpp, subtotal, hppTotal]
                );
                createdSaleItemIds.push(si.id);
                return si.id;
            };

            // Sale 1: EVENT, 2026-11-10, TUNAI, pCake x3 = 30000.99 / HPP 12000.33
            const s1 = await insertSale({
                entryMode: 'POS',
                channelId: chEventId,
                periodId: period1Id,
                txDate: '2026-11-10',
                txAt: '2026-11-10T04:00:00Z',
                timingBasis: 'EXACT',
                paymentMethod: 'TUNAI',
                totalAmount: '30000.99',
            });
            await insertProductSaleItem({
                saleId: s1,
                productId: pCakeId,
                qty: 3,
                unitPrice: '10000.33',
                unitHpp: '4000.11',
                subtotal: '30000.99',
                hppTotal: '12000.33',
            });

            // Sale 2: EVENT, 2026-11-11, QRIS, pCake x1 + pBread x2 = 20001.67 / HPP 8000.55
            const s2 = await insertSale({
                entryMode: 'POS',
                channelId: chEventId,
                periodId: period1Id,
                txDate: '2026-11-11',
                txAt: '2026-11-11T05:00:00Z',
                timingBasis: 'EXACT',
                paymentMethod: 'QRIS',
                totalAmount: '20001.67',
            });
            await insertProductSaleItem({
                saleId: s2,
                productId: pCakeId,
                qty: 1,
                unitPrice: '10000.33',
                unitHpp: '4000.11',
                subtotal: '10000.33',
                hppTotal: '4000.11',
            });
            await insertProductSaleItem({
                saleId: s2,
                productId: pBreadId,
                qty: 2,
                unitPrice: '5000.67',
                unitHpp: '2000.22',
                subtotal: '10001.34',
                hppTotal: '4000.44',
            });

            // Sale 3: EVENT VOID, 2026-11-11, TUNAI, pCake x5 = 50001.65 (harus diabaikan dari semua sum)
            const s3 = await insertSale({
                entryMode: 'POS',
                channelId: chEventId,
                periodId: period1Id,
                txDate: '2026-11-11',
                txAt: '2026-11-11T06:00:00Z',
                timingBasis: 'EXACT',
                paymentMethod: 'TUNAI',
                totalAmount: '50001.65',
                status: 'VOID',
            });
            await insertProductSaleItem({
                saleId: s3,
                productId: pCakeId,
                qty: 5,
                unitPrice: '10000.33',
                unitHpp: '4000.11',
                subtotal: '50001.65',
                hppTotal: '20000.55',
            });

            // Sale 4: CONSIGNMENT br1a (partner1), 2026-11-10, TRANSFER, pBread x4 = 18000.00 / HPP 8000.88
            const s4 = await insertSale({
                entryMode: 'OWNER_MANUAL',
                channelId: chConsignId,
                branchId: br1aId,
                txDate: '2026-11-10',
                paymentMethod: 'TRANSFER',
                totalAmount: '18000.00',
            });
            await insertProductSaleItem({
                saleId: s4,
                productId: pBreadId,
                qty: 4,
                unitPrice: '4500.00',
                unitHpp: '2000.22',
                subtotal: '18000.00',
                hppTotal: '8000.88',
            });

            // Sale 5: CONSIGNMENT br1b (partner1), 2026-11-11, TUNAI, pCake x2 = 18000.00 / HPP 8000.22
            const s5 = await insertSale({
                entryMode: 'OWNER_MANUAL',
                channelId: chConsignId,
                branchId: br1bId,
                txDate: '2026-11-11',
                paymentMethod: 'TUNAI',
                totalAmount: '18000.00',
            });
            await insertProductSaleItem({
                saleId: s5,
                productId: pCakeId,
                qty: 2,
                unitPrice: '9000.00',
                unitHpp: '4000.11',
                subtotal: '18000.00',
                hppTotal: '8000.22',
            });

            // Sale 6: CONSIGNMENT br2a (partner2), 2026-11-11, TRANSFER, pBread x1 = 4800.00 / HPP 2000.22
            const s6 = await insertSale({
                entryMode: 'OWNER_MANUAL',
                channelId: chConsignId,
                branchId: br2aId,
                txDate: '2026-11-11',
                paymentMethod: 'TRANSFER',
                totalAmount: '4800.00',
            });
            await insertProductSaleItem({
                saleId: s6,
                productId: pBreadId,
                qty: 1,
                unitPrice: '4800.00',
                unitHpp: '2000.22',
                subtotal: '4800.00',
                hppTotal: '2000.22',
            });

            // Sale 7: ONLINE Snackbox sbBox x3 @ 18000.00 = 54000.00 / HPP 20102.82 (packaging 4500.00)
            const s7 = await insertSale({
                entryMode: 'OWNER_MANUAL',
                channelId: chOnlineId,
                txDate: '2026-11-11',
                paymentMethod: 'QRIS',
                totalAmount: '54000.00',
            });
            const { rows: [siSb] } = await client.query(
                `INSERT INTO public.sale_items (
                    sale_id, snackbox_id, snackbox_version_id, composition_basis,
                    quantity, unit_price, unit_hpp, packaging_cost_per_package,
                    subtotal, hpp_total, hpp_basis
                 ) VALUES ($1, $2, $3, 'HISTORY_DATE', 3, 18000.00, 6700.94, 1500.00, 54000.00, 20102.82, 'HISTORY_DATE')
                 RETURNING id`,
                [s7, sbBoxId, sbVer.id]
            );
            createdSaleItemIds.push(siSb.id);

            const { rows: sicRows } = await client.query(
                `INSERT INTO public.sale_item_components (sale_item_id, product_id, quantity_per_package, unit_hpp, hpp_basis)
                 VALUES
                    ($1, $2, 2, 2000.22, 'HISTORY_DATE'),
                    ($1, $3, 1, 1200.50, 'HISTORY_DATE')
                 RETURNING id`,
                [siSb.id, pBreadId, pCompOnlyId]
            );
            createdSaleItemComponentIds.push(...sicRows.map((r) => r.id));

            // Sale 8: ONLINE Out-of-range 2026-10-15 (test filter tanggal WIB)
            const s8 = await insertSale({
                entryMode: 'OWNER_MANUAL',
                channelId: chOnlineId,
                txDate: '2026-10-15',
                paymentMethod: 'TUNAI',
                totalAmount: '10000.33',
            });
            await insertProductSaleItem({
                saleId: s8,
                productId: pCakeId,
                qty: 1,
                unitPrice: '10000.33',
                unitHpp: '4000.11',
                subtotal: '10000.33',
                hppTotal: '4000.11',
            });

            // 6. Income Categories & Incomes
            const { rows: [icOther] } = await client.query(
                `INSERT INTO public.income_categories (name, income_class) VALUES ($1, 'OTHER_REVENUE'::public.income_class) RETURNING id`,
                [`${TEST_PREFIX}_IncOther`]
            );
            const { rows: [icCap] } = await client.query(
                `INSERT INTO public.income_categories (name, income_class) VALUES ($1, 'CAPITAL'::public.income_class) RETURNING id`,
                [`${TEST_PREFIX}_IncCapital`]
            );
            createdIncomeCategoryIds.push(icOther.id, icCap.id);

            const { rows: incRows } = await client.query(
                `INSERT INTO public.incomes (category_id, transaction_date, amount, payment_method, status, created_by, voided_by, voided_at, void_reason)
                 VALUES
                    ($1, '2026-11-10', 12000.00, 'TUNAI'::public.payment_method, 'POSTED'::public.financial_status, $3, NULL, NULL, NULL),
                    ($2, '2026-11-11', 100000.00, 'TRANSFER'::public.payment_method, 'POSTED'::public.financial_status, $3, NULL, NULL, NULL),
                    ($1, '2026-11-11', 50000.00, 'QRIS'::public.payment_method, 'VOID'::public.financial_status, $3, $3, '2026-11-11T10:00:00Z', 'Void income test')
                 RETURNING id`,
                [icOther.id, icCap.id, ownerId]
            );
            createdIncomeIds.push(...incRows.map((r) => r.id));

            // 7. Expense Categories & Expenses (all 3 D1 values + NULL + VOID)
            const { rows: [ecOp] } = await client.query(
                `INSERT INTO public.expense_categories (name, report_treatment) VALUES ($1, 'OPERATING_EXPENSE') RETURNING id`,
                [`${TEST_PREFIX}_ExpOp`]
            );
            const { rows: [ecCogs] } = await client.query(
                `INSERT INTO public.expense_categories (name, report_treatment) VALUES ($1, 'COGS_PURCHASE') RETURNING id`,
                [`${TEST_PREFIX}_ExpCogs`]
            );
            const { rows: [ecDraw] } = await client.query(
                `INSERT INTO public.expense_categories (name, report_treatment) VALUES ($1, 'OWNER_DRAW_OR_PETTY_CASH') RETURNING id`,
                [`${TEST_PREFIX}_ExpDraw`]
            );
            const { rows: [ecNull] } = await client.query(
                `INSERT INTO public.expense_categories (name, report_treatment) VALUES ($1, NULL) RETURNING id`,
                [`${TEST_PREFIX}_ExpNull`]
            );
            createdExpenseCategoryIds.push(ecOp.id, ecCogs.id, ecDraw.id, ecNull.id);

            const { rows: expRows } = await client.query(
                `INSERT INTO public.expenses (category_id, transaction_date, amount, payment_method, period_id, branch_id, status, created_by, voided_by, voided_at, void_reason)
                 VALUES
                    ($1, '2026-11-10', 15000.00, 'TUNAI'::public.payment_method, $5, NULL, 'POSTED'::public.financial_status, $7, NULL, NULL, NULL),
                    ($2, '2026-11-10', 25000.00, 'TRANSFER'::public.payment_method, NULL, $6, 'POSTED'::public.financial_status, $7, NULL, NULL, NULL),
                    ($3, '2026-11-11', 10000.00, 'TUNAI'::public.payment_method, NULL, NULL, 'POSTED'::public.financial_status, $7, NULL, NULL, NULL),
                    ($4, '2026-11-11', 7500.00, 'QRIS'::public.payment_method, NULL, NULL, 'POSTED'::public.financial_status, $7, NULL, NULL, NULL),
                    ($1, '2026-11-11', 99999.00, 'TUNAI'::public.payment_method, NULL, NULL, 'VOID'::public.financial_status, $7, $7, '2026-11-11T10:00:00Z', 'Void expense test')
                 RETURNING id`,
                [ecOp.id, ecCogs.id, ecDraw.id, ecNull.id, period1Id, br1aId, ownerId]
            );
            createdExpenseIds.push(...expRows.map((r) => r.id));

            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    });

    after(async () => {
        try {
            if (createdSaleItemComponentIds.length > 0) {
                await pool.query(`DELETE FROM public.sale_item_components WHERE id = ANY($1::uuid[])`, [createdSaleItemComponentIds]);
            }
            if (createdSaleItemIds.length > 0) {
                await pool.query(`DELETE FROM public.sale_items WHERE id = ANY($1::uuid[])`, [createdSaleItemIds]);
            }
            if (createdStockHistoryIds.length > 0) {
                await pool.query(`DELETE FROM public.stock_history WHERE id = ANY($1::uuid[])`, [createdStockHistoryIds]);
            }
            if (createdDeliveryItemIds.length > 0) {
                await pool.query(`DELETE FROM public.stock_delivery_items WHERE id = ANY($1::uuid[])`, [createdDeliveryItemIds]);
            }
            if (createdDeliveryIds.length > 0) {
                await pool.query(`DELETE FROM public.stock_deliveries WHERE id = ANY($1::uuid[])`, [createdDeliveryIds]);
            }
            if (createdSaleIds.length > 0) {
                await pool.query(`DELETE FROM public.sales WHERE id = ANY($1::uuid[])`, [createdSaleIds]);
            }
            if (createdExpenseIds.length > 0) {
                await pool.query(`DELETE FROM public.expenses WHERE id = ANY($1::uuid[])`, [createdExpenseIds]);
            }
            if (createdExpenseCategoryIds.length > 0) {
                await pool.query(`DELETE FROM public.expense_categories WHERE id = ANY($1::uuid[])`, [createdExpenseCategoryIds]);
            }
            if (createdIncomeIds.length > 0) {
                await pool.query(`DELETE FROM public.incomes WHERE id = ANY($1::uuid[])`, [createdIncomeIds]);
            }
            if (createdIncomeCategoryIds.length > 0) {
                await pool.query(`DELETE FROM public.income_categories WHERE id = ANY($1::uuid[])`, [createdIncomeCategoryIds]);
            }
            if (createdDailyStockIds.length > 0) {
                await pool.query(`DELETE FROM public.event_daily_stocks WHERE id = ANY($1::uuid[])`, [createdDailyStockIds]);
            }
            if (createdPeriodIds.length > 0) {
                await pool.query(`DELETE FROM public.event_periods WHERE id = ANY($1::uuid[])`, [createdPeriodIds]);
            }
            if (createdEventIds.length > 0) {
                await pool.query(`DELETE FROM public.events WHERE id = ANY($1::uuid[])`, [createdEventIds]);
            }
            if (createdBranchIds.length > 0) {
                await pool.query(`DELETE FROM public.consignment_branches WHERE id = ANY($1::uuid[])`, [createdBranchIds]);
            }
            if (createdPartnerIds.length > 0) {
                await pool.query(`DELETE FROM public.consignment_partners WHERE id = ANY($1::uuid[])`, [createdPartnerIds]);
            }
            if (createdChannelIds.length > 0) {
                await pool.query(`DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])`, [createdChannelIds]);
            }
            if (createdSnackboxVersionIds.length > 0) {
                await pool.query(`DELETE FROM public.snackbox_version_items WHERE snackbox_version_id = ANY($1::uuid[])`, [createdSnackboxVersionIds]);
                await pool.query(`DELETE FROM public.snackbox_versions WHERE id = ANY($1::uuid[])`, [createdSnackboxVersionIds]);
            }
            if (createdSnackboxIds.length > 0) {
                await pool.query(`DELETE FROM public.snackbox_items WHERE snackbox_id = ANY($1::uuid[])`, [createdSnackboxIds]);
                await pool.query(`DELETE FROM public.snackboxes WHERE id = ANY($1::uuid[])`, [createdSnackboxIds]);
            }
            if (createdProductIds.length > 0) {
                await pool.query(`DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])`, [createdProductIds]);
                await pool.query(`DELETE FROM public.products WHERE id = ANY($1::uuid[])`, [createdProductIds]);
            }
            if (createdProductCategoryIds.length > 0) {
                await pool.query(`DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])`, [createdProductCategoryIds]);
            }
            if (createdUserIds.length > 0) {
                await pool.query(`DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
                await pool.query(`DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
            }
        } finally {
            await closeMainServer?.();
        }
    });

    it('menegakkan auth, must_change_password, RBAC pre-validasi 403 (ADMIN/SPG), dan Cache-Control: no-store', async () => {
        const endpoints = [
            '/api/v1/reports/financial-summary',
            '/api/v1/reports/sales-breakdown',
            '/api/v1/reports/product-sales',
            '/api/v1/reports/event-stock-utilization',
        ];

        for (const ep of endpoints) {
            const unauth = await fetch(`${baseUrl}${ep}`);
            assert.equal(unauth.status, 401);
            assert.equal(unauth.headers.get('cache-control'), 'no-store');

            const mcp = await fetch(`${baseUrl}${ep}`, {
                headers: { Cookie: mustChangeOwnerCookie },
            });
            assert.equal(mcp.status, 403);

            for (const staffCookie of [adminCookie, spgCookie]) {
                // Invalid query param + invalid date wajib tetap mengembalikan 403 (RBAC sebelum validator)
                const res = await fetch(`${baseUrl}${ep}?from_date=not-a-date&bad_param=1`, {
                    headers: { Cookie: staffCookie },
                });
                assert.equal(res.status, 403);
            }
        }

        // SUPERADMIN invalid query -> 400
        const badQuery = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?partner_id=${partner1Id}&period_id=${period1Id}`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(badQuery.status, 400);
    });

    it('rekonsiliasi eksak 3 blok D1 GET /api/v1/reports/financial-summary (global, VOID, CAPITAL, COGS_PURCHASE, NULL warning, & scoped)', async () => {
        const res = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?from_date=2026-11-10&to_date=2026-11-11`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        const { data } = await res.json();

        assert.equal(data.scope_mode, 'GLOBAL');
        assert.equal(data.warnings.length, 1);
        assert.match(data.warnings[0], /report_treatment NULL/i);

        // Block 1: Sales Gross Profit
        assert.equal(data.sales_gross_profit.posted_transactions, 6);
        assert.equal(data.sales_gross_profit.void_transactions, 1);
        assert.equal(data.sales_gross_profit.total_revenue, '144802.66');
        assert.equal(data.sales_gross_profit.total_hpp, '58105.02');
        assert.equal(data.sales_gross_profit.gross_profit, '86697.64');
        assert.equal(data.sales_gross_profit.gross_margin_pct, 59.87);

        const pmSales = Object.fromEntries(
            data.sales_gross_profit.by_payment_method.map((r) => [r.payment_method, r])
        );
        assert.equal(pmSales.TUNAI.total_revenue, '48000.99');
        assert.equal(pmSales.TUNAI.void_transactions, 1);
        assert.equal(pmSales.QRIS.total_revenue, '74001.67');
        assert.equal(pmSales.TRANSFER.total_revenue, '22800.00');

        // Block 2: Operating Profit Estimate (D1)
        const op = data.operating_profit_estimate;
        assert.equal(op.sales_gross_profit, '86697.64');
        assert.equal(op.other_revenue, '12000.00');
        assert.equal(op.operating_expense, '15000.00');
        assert.equal(op.estimated_operating_profit, '83697.64');
        assert.equal(op.excluded_capital_inflow, '100000.00');
        assert.equal(op.excluded_cogs_purchase, '25000.00');
        assert.equal(op.excluded_owner_draw_or_petty_cash, '10000.00');
        assert.equal(op.unclassified_expense_amount, '7500.00');
        assert.equal(op.unclassified_expense_transactions, 1);
        assert.equal(op.has_unclassified_expenses, true);

        // Block 3: Cash Flow (D1)
        const cf = data.cash_flow;
        assert.equal(cf.cash_in.sales_revenue, '144802.66');
        assert.equal(cf.cash_in.other_revenue, '12000.00');
        assert.equal(cf.cash_in.capital_inflow, '100000.00');
        assert.equal(cf.cash_in.total_cash_in, '256802.66');
        assert.equal(cf.cash_out.total_cash_out, '57500.00');
        assert.equal(cf.net_cash_flow, '199302.66');

        const pmCash = Object.fromEntries(cf.by_payment_method.map((r) => [r.payment_method, r]));
        assert.equal(pmCash.TUNAI.total_cash_in, '60000.99');
        assert.equal(pmCash.TUNAI.total_cash_out, '25000.00');
        assert.equal(pmCash.TUNAI.net_cash_flow, '35000.99');
        assert.equal(pmCash.QRIS.net_cash_flow, '66501.67');
        assert.equal(pmCash.TRANSFER.net_cash_flow, '97800.00');

        // Scoped filter period_id -> hanya Sale 1+2 (VOID Sale 3 dikecualikan) + Expense period1 (15000), incomes 0.00
        const scopedRes = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?from_date=2026-11-10&to_date=2026-11-11&period_id=${period1Id}`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(scopedRes.status, 200);
        const scoped = (await scopedRes.json()).data;
        assert.equal(scoped.scope_mode, 'SCOPED');
        assert.equal(scoped.sales_gross_profit.total_revenue, '50002.66');
        assert.equal(scoped.sales_gross_profit.total_hpp, '20000.88');
        assert.equal(scoped.operating_profit_estimate.other_revenue, '0.00');
        assert.equal(scoped.operating_profit_estimate.operating_expense, '15000.00');
        assert.equal(scoped.operating_profit_estimate.estimated_operating_profit, '15001.78');
        assert.equal(scoped.cash_flow.net_cash_flow, '35002.66');

        // Regresi HIGH-1: kombinasi channel_id + period_id wajib tidak membocorkan expense periode
        const chPeriodRes = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?from_date=2026-11-10&to_date=2026-11-11&channel_id=${chOnlineId}&period_id=${period1Id}`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(chPeriodRes.status, 200);
        const chPeriod = (await chPeriodRes.json()).data;
        assert.equal(chPeriod.scope_mode, 'SCOPED');
        assert.equal(chPeriod.sales_gross_profit.total_revenue, '0.00');
        assert.equal(chPeriod.operating_profit_estimate.operating_expense, '0.00');
        assert.equal(chPeriod.cash_flow.cash_out.total_cash_out, '0.00');
        assert.ok(chPeriod.warnings.length >= 2);

        // Regresi HIGH-1: channel_kind=ONLINE -> pengeluaran 0.00 + warning
        const onlineScopeRes = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?from_date=2026-11-10&to_date=2026-11-11&channel_kind=ONLINE`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(onlineScopeRes.status, 200);
        const onlineScope = (await onlineScopeRes.json()).data;
        assert.equal(onlineScope.sales_gross_profit.total_revenue, '54000.00');
        assert.equal(onlineScope.operating_profit_estimate.operating_expense, '0.00');
        assert.equal(onlineScope.cash_flow.cash_out.total_cash_out, '0.00');
        assert.ok(onlineScope.warnings.length >= 2);

        // Regresi HIGH-2: partner_id + branch_id yang tidak beririsan mengembalikan 0.00 pada sales & expenses
        const mismatchConsignRes = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?from_date=2026-11-10&to_date=2026-11-11&partner_id=${partner2Id}&branch_id=${br1aId}`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(mismatchConsignRes.status, 200);
        const mismatchConsign = (await mismatchConsignRes.json()).data;
        assert.equal(mismatchConsign.sales_gross_profit.total_revenue, '0.00');
        assert.equal(mismatchConsign.operating_profit_estimate.excluded_cogs_purchase, '0.00');
        assert.equal(mismatchConsign.cash_flow.cash_out.total_cash_out, '0.00');

        // Rentang tanggal kosong -> 0.00 dan null percentage tanpa error
        const emptyRes = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?from_date=2099-01-01&to_date=2099-01-02`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(emptyRes.status, 200);
        const empty = (await emptyRes.json()).data;
        assert.equal(empty.sales_gross_profit.total_revenue, '0.00');
        assert.equal(empty.sales_gross_profit.gross_margin_pct, null);
        assert.equal(empty.operating_profit_estimate.has_unclassified_expenses, false);
        assert.deepEqual(empty.warnings, []);
    });

    it('rekonsiliasi eksak GET /sales-breakdown, /product-sales (anti double-count snackbox), dan /event-stock-utilization', async () => {
        // 1. Sales Breakdown
        const bdRes = await fetch(
            `${baseUrl}/api/v1/reports/sales-breakdown?from_date=2026-11-10&to_date=2026-11-11`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(bdRes.status, 200);
        const bd = (await bdRes.json()).data;
        assert.equal(bd.summary.total_revenue, '144802.66');
        assert.equal(bd.by_channel.length, 3);
        assert.equal(bd.by_consignment_partner.length, 2);

        const p1 = bd.by_consignment_partner.find((p) => p.partner_id === partner1Id);
        assert.equal(p1.total_revenue, '36000.00');
        assert.equal(p1.total_hpp, '16001.10');
        assert.equal(p1.gross_profit, '19998.90');
        assert.equal(p1.branches.length, 2);
        assert.equal(bd.by_event_period.length, 1);
        assert.equal(bd.by_event_period[0].total_revenue, '50002.66');
        assert.equal(bd.by_date.length, 2);
        assert.equal(bd.by_date[0].transaction_date, '2026-11-10');
        assert.equal(bd.by_date[0].total_revenue, '48000.99');
        assert.equal(bd.by_date[1].transaction_date, '2026-11-11');
        assert.equal(bd.by_date[1].total_revenue, '96801.67');

        // 2. Product Sales (ekspansi snackbox component tanpa double-count revenue paket)
        const psRes = await fetch(
            `${baseUrl}/api/v1/reports/product-sales?from_date=2026-11-10&to_date=2026-11-11`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(psRes.status, 200);
        const ps = (await psRes.json()).data;
        assert.equal(ps.reconciliation.total_standalone_revenue, '90802.66');
        assert.equal(ps.reconciliation.total_snackbox_revenue, '54000.00');
        assert.equal(ps.reconciliation.combined_sales_revenue, '144802.66');
        assert.equal(ps.reconciliation.total_standalone_hpp, '38002.20');
        assert.equal(ps.reconciliation.total_snackbox_hpp, '20102.82');
        assert.equal(ps.reconciliation.combined_sales_hpp, '58105.02');
        assert.equal(ps.reconciliation.standalone_units_total, 13);
        assert.equal(ps.reconciliation.component_units_total, 9);

        const prodMap = Object.fromEntries(ps.products.map((p) => [p.product_id, p]));
        assert.equal(prodMap[pCakeId].standalone_units_sold, 6);
        assert.equal(prodMap[pCakeId].package_component_units_sold, 0);
        assert.equal(prodMap[pCakeId].total_units_sold, 6);
        assert.equal(prodMap[pCakeId].standalone_revenue, '58001.32');

        assert.equal(prodMap[pBreadId].standalone_units_sold, 7);
        assert.equal(prodMap[pBreadId].package_component_units_sold, 6);
        assert.equal(prodMap[pBreadId].total_units_sold, 13);
        assert.equal(prodMap[pBreadId].standalone_revenue, '32801.34');

        assert.equal(prodMap[pCompOnlyId].can_sell_individually, false);
        assert.equal(prodMap[pCompOnlyId].standalone_units_sold, 0);
        assert.equal(prodMap[pCompOnlyId].package_component_units_sold, 3);
        assert.equal(prodMap[pCompOnlyId].standalone_revenue, '0.00');
        assert.equal(prodMap[pCompOnlyId].package_component_hpp_informational, '3601.50');

        assert.equal(ps.snackboxes.length, 1);
        assert.equal(ps.snackboxes[0].packages_sold, 3);
        assert.equal(ps.snackboxes[0].total_revenue, '54000.00');
        assert.equal(ps.snackboxes[0].total_hpp, '20102.82');
        assert.equal(ps.snackboxes[0].total_packaging_cost, '4500.00');
        assert.equal(ps.reconciliation_scope, 'EXACT');
        assert.deepEqual(ps.warnings, []);

        // Regresi MEDIUM-1: product_id filter menyaring snackboxes juga & menandai reconciliation_scope = SALES_SCOPE
        const psCakeOnlyRes = await fetch(
            `${baseUrl}/api/v1/reports/product-sales?from_date=2026-11-10&to_date=2026-11-11&product_id=${pCakeId}`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(psCakeOnlyRes.status, 200);
        const psCakeOnly = (await psCakeOnlyRes.json()).data;
        assert.equal(psCakeOnly.products.length, 1);
        assert.equal(psCakeOnly.products[0].product_id, pCakeId);
        assert.equal(psCakeOnly.snackboxes.length, 0);
        assert.equal(psCakeOnly.reconciliation_scope, 'SALES_SCOPE');
        assert.equal(psCakeOnly.warnings.length, 1);

        const psBreadOnlyRes = await fetch(
            `${baseUrl}/api/v1/reports/product-sales?from_date=2026-11-10&to_date=2026-11-11&product_id=${pBreadId}`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(psBreadOnlyRes.status, 200);
        const psBreadOnly = (await psBreadOnlyRes.json()).data;
        assert.equal(psBreadOnly.products.length, 1);
        assert.equal(psBreadOnly.snackboxes.length, 1);

        // snackbox_id filter + pagination/sort
        const psSbOnlyRes = await fetch(
            `${baseUrl}/api/v1/reports/product-sales?from_date=2026-11-10&to_date=2026-11-11&snackbox_id=${sbBoxId}&page=1&limit=1&sort_by=product_name&sort_order=asc`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(psSbOnlyRes.status, 200);
        const psSbOnly = (await psSbOnlyRes.json()).data;
        assert.equal(psSbOnly.products.length, 1);
        assert.equal(psSbOnly.pagination.total, 2);
        assert.equal(psSbOnly.reconciliation.total_standalone_revenue, '0.00');
        assert.equal(psSbOnly.reconciliation.total_snackbox_revenue, '54000.00');
        assert.equal(psSbOnly.reconciliation_scope, 'EXACT');
        assert.deepEqual(psSbOnly.warnings, []);

        // 3. Event Daily Stock Utilization
        const suRes = await fetch(
            `${baseUrl}/api/v1/reports/event-stock-utilization?period_id=${period1Id}&from_date=2026-11-10&to_date=2026-11-11&sort_by=stock_date&sort_order=asc`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(suRes.status, 200);
        const su = (await suRes.json()).data;
        assert.equal(su.summary.total_records, 3);
        assert.equal(su.summary.total_allocated_stock, 20);
        assert.equal(su.summary.total_received_stock, 11);
        assert.equal(su.summary.total_in_transit_quantity, 2);
        assert.equal(su.summary.total_needs_review_quantity, 3);
        assert.equal(su.summary.total_cancelled_quantity, 1);
        assert.equal(su.summary.total_sold_quantity, 6);
        assert.equal(su.summary.total_manual_adjustment_available, 1);
        assert.equal(su.summary.total_remaining_stock, 6);
        assert.equal(su.summary.total_sales_revenue, '50002.66');
        assert.equal(su.summary.total_sales_hpp, '20000.88');
        assert.equal(su.summary.total_gross_profit, '30001.78');

        const cakeDay1 = su.items.find(
            (i) => i.product_id === pCakeId && i.stock_date === '2026-11-10'
        );
        assert.equal(cakeDay1.allocated_stock, 10);
        assert.equal(cakeDay1.received_stock, 5);
        assert.equal(cakeDay1.sold_quantity, 3);
        assert.equal(cakeDay1.manual_adjustment_available, 1);
        assert.equal(cakeDay1.receipt_rate_pct, 50);
        assert.equal(cakeDay1.sell_through_pct, 60);
        assert.equal(cakeDay1.allocation_utilization_pct, 30);

        // Regresi LOW-1: rentang kosong pada event-stock-utilization
        const suEmptyRes = await fetch(
            `${baseUrl}/api/v1/reports/event-stock-utilization?from_date=2099-01-01&to_date=2099-01-02`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(suEmptyRes.status, 200);
        const suEmpty = (await suEmptyRes.json()).data;
        assert.deepEqual(suEmpty.items, []);
        assert.equal(suEmpty.summary.total_records, 0);
        assert.equal(suEmpty.summary.receipt_rate_pct, null);
        assert.equal(suEmpty.summary.sell_through_pct, null);
        assert.equal(suEmpty.summary.allocation_utilization_pct, null);
        assert.equal(suEmpty.summary.total_sales_revenue, '0.00');
    });

    it('konsistensi snapshot REPEATABLE READ READ ONLY mencegah torn read saat ada penjualan baru di tengah pembuatan laporan', async () => {
        const appName = `race_report_snapshot_${Date.now()}`;
        const racePool = createRacePool(appName);
        const afterSalesSummary = createDeferred();
        const releaseReport = createDeferred();
        const pendingReleases = [releaseReport];

        const wrappedDb = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const client = await racePool.connect();
                    const origQuery = client.query.bind(client);
                    return {
                        release: (err) => client.release(err),
                        query: async (sql, params) => {
                            const result = await origQuery(sql, params);
                            if (
                                typeof sql === 'string' &&
                                /COUNT\(\*\) FILTER[\s\S]*AS total_revenue/.test(sql) &&
                                !/GROUP BY fs\./.test(sql)
                            ) {
                                afterSalesSummary.resolve();
                                await waitWithTimeout(
                                    releaseReport.promise,
                                    4000,
                                    'releaseReport barrier'
                                );
                            }
                            return result;
                        },
                    };
                },
            },
        };

        const raceApp = appModule.createApp({ authConfig, db: wrappedDb });
        const raceServer = await startTestServer(raceApp);
        let testError = null;
        let concurrentSaleId = null;
        let concurrentSaleItemId = null;

        try {
            const pReport = fetch(
                `${raceServer.baseUrl}/api/v1/reports/financial-summary?from_date=2026-11-10&to_date=2026-11-11`,
                { headers: { Cookie: ownerCookie } }
            );
            pReport.catch(() => {});

            await waitWithTimeout(
                afterSalesSummary.promise,
                4000,
                'laporan selesai membaca Block 1 total_revenue'
            );

            // Commit penjualan baru di koneksi terpisah SEBELUM laporan membaca breakdown by_payment_method
            const { rows: [newSale] } = await pool.query(
                `INSERT INTO public.sales (
                    entry_mode, channel_id, transaction_date, timing_basis, payment_method,
                    total_amount, status, created_by
                 ) VALUES ('OWNER_MANUAL', $1, '2026-11-11', 'DATE_ONLY', 'TUNAI', 77777.00, 'POSTED', $2)
                 RETURNING id`,
                [chOnlineId, ownerId]
            );
            concurrentSaleId = newSale.id;
            const { rows: [newItem] } = await pool.query(
                `INSERT INTO public.sale_items (
                    sale_id, product_id, quantity, unit_price, unit_hpp,
                    packaging_cost_per_package, subtotal, hpp_total, hpp_basis
                 ) VALUES ($1, $2, 1, 77777.00, 10000.00, 0, 77777.00, 10000.00, 'EXACT')
                 RETURNING id`,
                [concurrentSaleId, pCakeId]
            );
            concurrentSaleItemId = newItem.id;

            releaseReport.resolve();
            const repRes = await waitWithTimeout(pReport, 4000, 'respons laporan selesai');
            assert.equal(repRes.status, 200);
            const rep = (await repRes.json()).data;

            // Block 1 & breakdown metode pembayaran tetap 100% konsisten pada titik snapshot sebelum penjualan baru (144802.66)!
            assert.equal(rep.sales_gross_profit.total_revenue, '144802.66');
            const tunai = rep.sales_gross_profit.by_payment_method.find(
                (m) => m.payment_method === 'TUNAI'
            );
            assert.equal(tunai.total_revenue, '48000.99');
        } catch (err) {
            testError = err;
            throw err;
        } finally {
            for (const d of pendingReleases) d.resolve();
            if (concurrentSaleItemId) {
                await pool
                    .query(`DELETE FROM public.sale_items WHERE id = $1`, [concurrentSaleItemId])
                    .catch(() => {});
            }
            if (concurrentSaleId) {
                await pool
                    .query(`DELETE FROM public.sales WHERE id = $1`, [concurrentSaleId])
                    .catch(() => {});
            }
            try {
                await raceServer.close();
            } catch (e) {
                if (!testError) throw e;
            }
            try {
                await waitWithTimeout(racePool.end(), 5000, 'racePool.end()');
            } catch (e) {
                if (!testError) throw e;
            }
            try {
                await confirmTerminateRaceBackends(appName);
            } catch (e) {
                if (!testError) throw e;
            }
        }
    });
});
