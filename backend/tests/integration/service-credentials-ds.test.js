const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadDsConfig } = require('../../src/config/ds.config');
const { createDsForecastClient } = require('../../src/services/dsForecastClient.service');
const { createDsReadRateLimiter } = require('../../src/middlewares/rateLimit.middleware');
const { hashServiceToken } = require('../../src/services/serviceCredential.service');
const { SERVICE_TOKEN_REGEX } = require('../../src/validators/serviceCredential.validator');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_ds_${Date.now()}`;

const FORBIDDEN_PII_SECRET_KEYS = new Set([
    'customer_name',
    'customer_whatsapp',
    'created_by',
    'voided_by',
    'void_reason',
    'entry_reason',
    'token',
    'token_hash',
    'password',
    'password_hash',
    'email',
    'phone_number',
    'address',
]);

function collectObjectKeys(value, out = new Set()) {
    if (Array.isArray(value)) {
        for (const item of value) {
            collectObjectKeys(item, out);
        }
        return out;
    }
    if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
            out.add(k);
            collectObjectKeys(v, out);
        }
    }
    return out;
}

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

async function closeServer(server) {
    if (!server) return;
    const closePromise = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections?.();
    await waitWithTimeout(closePromise, 5000, 'penutupan HTTP server');
}

function createRacePool(applicationName) {
    return createTestPool({ applicationName });
}

async function waitForBlockedBackend(applicationName, expectedBlockerPid = null) {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
        const { rows } = await pool.query(
            `SELECT pid, pg_blocking_pids(pid) AS blocking_pids
             FROM pg_stat_activity
             WHERE application_name = $1
               AND pid <> pg_backend_pid()
               AND cardinality(pg_blocking_pids(pid)) > 0`,
            [applicationName]
        );
        if (rows.length > 0) {
            if (!expectedBlockerPid) {
                return rows;
            }
            if (rows.some((r) => r.blocking_pids.includes(expectedBlockerPid))) {
                return rows;
            }
        }
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`Timeout menunggu query race terblokir pada ${applicationName}`);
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

describe('Slice 20 Integration: Service Credentials (DS_READ), Curated DS API, Forecast Proxy & PG Races', () => {
    let baseUrl;
    let closeMainServer;
    let authConfig;

    let ownerUserId;
    let ownerCookie;
    let adminCookie;
    let spgCookie;

    let onlineChannelId;
    let eventChannelId;
    let consignmentChannelId;
    let partnerId;
    let branchId;
    let eventId;
    let periodId;
    let productCategoryId;
    let prodAId;
    let prodBId;
    let prodAPriceHistoryId;
    let prodBPriceHistoryId;
    let snackboxId;
    let snackboxVersionId;
    let dailyStockId;
    let deliveryId;
    let expenseCatOpId;
    let expenseCatUnclassifiedId;

    const createdUserIds = [];
    const createdCredentialIds = [];
    const createdCategoryIds = [];
    const createdProductIds = [];
    const createdSnackboxIds = [];
    const createdChannelIds = [];
    const createdPartnerIds = [];
    const createdBranchIds = [];
    const createdEventIds = [];
    const createdPeriodIds = [];
    const createdDailyStockIds = [];
    const createdDeliveryIds = [];
    const createdSaleIds = [];
    const createdExpenseCategoryIds = [];
    const createdExpenseIds = [];

    const activeRaceCleanupFns = [];

    async function seedUserWithSession(role, tag) {
        const userId = randomUUID();
        const sessionId = randomUUID();
        const rawToken = generateToken();
        const tokenHash = hashToken(rawToken);
        const passwordHash = await hashPassword('Password123!');

        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address, role, is_active, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false)`,
            [
                userId,
                `${TEST_PREFIX} ${tag}`,
                `${TEST_PREFIX}_${tag}`,
                `${TEST_PREFIX}_${tag}@example.test`,
                passwordHash,
                '081234567890',
                'Jl. Test AK Bakery No. 20',
                role,
            ]
        );
        createdUserIds.push(userId);

        await pool.query(
            `INSERT INTO public.user_sessions (id, user_id, token, expires_at)
             VALUES ($1, $2, $3, now() + interval '1 day')`,
            [sessionId, userId, tokenHash]
        );

        return {
            userId,
            cookie: `${authConfig.sessionCookieName}=${rawToken}`,
        };
    }

    async function apiJson(path, { method = 'GET', cookie, body, origin = ORIGIN, headers = {}, targetUrl = baseUrl } = {}) {
        const reqHeaders = { ...headers };
        if (cookie) reqHeaders.Cookie = cookie;
        if (origin !== undefined && method !== 'GET' && method !== 'HEAD') {
            reqHeaders.Origin = origin;
        }
        let payload;
        if (body !== undefined) {
            if (!reqHeaders['Content-Type']) {
                reqHeaders['Content-Type'] = 'application/json';
            }
            payload = typeof body === 'string' ? body : JSON.stringify(body);
        }
        const res = await fetch(`${targetUrl}${path}`, {
            method,
            headers: reqHeaders,
            body: payload,
            signal: AbortSignal.timeout(10000),
        });
        const json = await res.json();
        return { res, json };
    }

    before(async () => {
        authConfig = loadAuthConfig();
        const serverInfo = await startTestServer();
        baseUrl = serverInfo.baseUrl;
        closeMainServer = serverInfo.close;

        const owner = await seedUserWithSession('SUPERADMIN', 'owner');
        ownerUserId = owner.userId;
        ownerCookie = owner.cookie;

        const admin = await seedUserWithSession('ADMIN', 'admin');
        adminCookie = admin.cookie;

        const spg = await seedUserWithSession('SPG', 'spg');
        spgCookie = spg.cookie;

        // Seed master catalog, channels, consignment, event, stocks, sales, expenses
        productCategoryId = randomUUID();
        createdCategoryIds.push(productCategoryId);
        await pool.query(
            `INSERT INTO public.product_categories (id, name, is_active) VALUES ($1, $2, true)`,
            [productCategoryId, `${TEST_PREFIX}_Kategori Roti`]
        );

        prodAId = randomUUID();
        prodBId = randomUUID();
        createdProductIds.push(prodAId, prodBId);

        const seedClient = await pool.connect();
        try {
            await seedClient.query('BEGIN');
            await seedClient.query(`SELECT set_config('app.current_actor_id', $1, true)`, [ownerUserId]);
            await seedClient.query(
                `INSERT INTO public.products (
                    id, product_category_id, product_code, name, retail_price, hpp, is_active, can_sell_individually, is_published
                 )
                 VALUES
                    ($1, $3, 'P001', $4, 10000.00, 4000.00, true, true, true),
                    ($2, $3, NULL, $5, 6000.00, 3000.00, true, false, false)`,
                [
                    prodAId,
                    prodBId,
                    productCategoryId,
                    `${TEST_PREFIX}_Roti Satuan`,
                    `${TEST_PREFIX}_Komponen Eksklusif`,
                ]
            );
            await seedClient.query('COMMIT');
        } catch (err) {
            await seedClient.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            seedClient.release();
        }

        const phRes = await pool.query(
            `SELECT id, product_id FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])`,
            [[prodAId, prodBId]]
        );
        for (const r of phRes.rows) {
            if (r.product_id === prodAId) prodAPriceHistoryId = r.id;
            if (r.product_id === prodBId) prodBPriceHistoryId = r.id;
        }

        snackboxId = randomUUID();
        snackboxVersionId = randomUUID();
        createdSnackboxIds.push(snackboxId);
        await pool.query(
            `INSERT INTO public.snackboxes (id, name, packaging_cost, is_active, is_published)
             VALUES ($1, $2, 2000.00, true, true)`,
            [snackboxId, `${TEST_PREFIX}_Paket Snackbox`]
        );
        await pool.query(
            `INSERT INTO public.snackbox_items (snackbox_id, product_id, quantity)
             VALUES ($1, $2, 2), ($1, $3, 1)`,
            [snackboxId, prodAId, prodBId]
        );
        await pool.query(
            `INSERT INTO public.snackbox_versions (id, snackbox_id, packaging_cost, changed_by)
             VALUES ($1, $2, 2000.00, $3)`,
            [snackboxVersionId, snackboxId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.snackbox_version_items (snackbox_version_id, product_id, quantity)
             VALUES ($1, $2, 2), ($1, $3, 1)`,
            [snackboxVersionId, prodAId, prodBId]
        );

        onlineChannelId = randomUUID();
        eventChannelId = randomUUID();
        consignmentChannelId = randomUUID();
        createdChannelIds.push(onlineChannelId, eventChannelId, consignmentChannelId);
        await pool.query(
            `INSERT INTO public.sales_channels (id, name, channel_kind, is_active)
             VALUES
                ($1, $4, 'ONLINE', true),
                ($2, $5, 'EVENT', true),
                ($3, $6, 'CONSIGNMENT', true)`,
            [
                onlineChannelId,
                eventChannelId,
                consignmentChannelId,
                `${TEST_PREFIX}_WhatsApp`,
                `${TEST_PREFIX}_Booth Event`,
                `${TEST_PREFIX}_Transmart`,
            ]
        );

        partnerId = randomUUID();
        branchId = randomUUID();
        createdPartnerIds.push(partnerId);
        createdBranchIds.push(branchId);
        await pool.query(
            `INSERT INTO public.consignment_partners (id, name, is_active) VALUES ($1, $2, true)`,
            [partnerId, `${TEST_PREFIX}_Transmart Partner`]
        );
        await pool.query(
            `INSERT INTO public.consignment_branches (id, partner_id, name, branch_code, city, is_active)
             VALUES ($1, $2, $3, $4, 'Jakarta', true)`,
            [branchId, partnerId, `${TEST_PREFIX}_Cabang Cibubur`, `CB-${Date.now().toString().slice(-6)}`]
        );

        eventId = randomUUID();
        periodId = randomUUID();
        createdEventIds.push(eventId);
        createdPeriodIds.push(periodId);
        await pool.query(
            `INSERT INTO public.events (id, name, is_active) VALUES ($1, $2, true)`,
            [eventId, `${TEST_PREFIX}_Expo Kuliner`]
        );
        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, '2026-12-01T01:00:00Z', '2026-12-10T15:00:00Z', 'Hall A Senayan')`,
            [periodId, eventId]
        );

        // Daily stock + 2 deliveries + 2 stock corrections (N x M anti-fan-out fixture)
        dailyStockId = randomUUID();
        deliveryId = randomUUID();
        const delivery2Id = randomUUID();
        createdDailyStockIds.push(dailyStockId);
        createdDeliveryIds.push(deliveryId, delivery2Id);
        await pool.query(
            `INSERT INTO public.event_daily_stocks (id, period_id, stock_date, product_id, initial_stock, real_time_stock)
             VALUES ($1, $2, '2026-12-05', $3, 15, 19)`,
            [dailyStockId, periodId, prodAId]
        );
        await pool.query(
            `INSERT INTO public.stock_deliveries (id, period_id, sent_by, sent_at, dispatch_note)
             VALUES
                ($1, $3, $4, '2026-12-05T01:00:00Z', 'Kirim pagi'),
                ($2, $3, $4, '2026-12-05T03:00:00Z', 'Kirim siang')`,
            [deliveryId, delivery2Id, periodId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.stock_delivery_items (
                delivery_id, daily_stock_id, quantity, status, received_on, received_at, confirmed_by, confirmed_at
             )
             VALUES
                ($1, $3, 10, 'RECEIVED', '2026-12-05', '2026-12-05T02:00:00Z', $4, '2026-12-05T02:00:00Z'),
                ($2, $3, 5, 'RECEIVED', '2026-12-05', '2026-12-05T03:30:00Z', $4, '2026-12-05T03:30:00Z')`,
            [deliveryId, delivery2Id, dailyStockId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.stock_history (
                daily_stock_id, action, initial_before, initial_after, available_before, available_after,
                actor_id, reason, occurred_at, operation_key
             )
             VALUES
                ($1, 'STOCK_CORRECTION', 15, 15, 23, 21, $2, 'Koreksi fisik 1', '2026-12-05T08:00:00Z', $3),
                ($1, 'STOCK_CORRECTION', 15, 15, 21, 20, $2, 'Koreksi fisik 2', '2026-12-05T09:00:00Z', $4)`,
            [dailyStockId, ownerUserId, `${TEST_PREFIX}_corr_1`, `${TEST_PREFIX}_corr_2`]
        );

        // Sales: Sale 1 (ONLINE product), Sale 2 (EVENT product + snackbox), Sale 2b (2nd EVENT product sale), Sale 3 (VOID)
        const sale1Id = randomUUID();
        const sale2Id = randomUUID();
        const sale2bId = randomUUID();
        const sale3Id = randomUUID();
        createdSaleIds.push(sale1Id, sale2Id, sale2bId, sale3Id);

        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, transaction_date, transaction_at, timing_basis, payment_method,
                customer_name, customer_whatsapp, total_amount, status, created_by
             )
             VALUES ($1, 'MANUAL', $2, '2026-12-04', NULL, 'DATE_ONLY', 'TRANSFER',
                     'Rahasia Ibu Sari', '081299998888', 30000.00, 'POSTED', $3)`,
            [sale1Id, onlineChannelId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.sale_items (
                sale_id, product_id, quantity, unit_price, unit_hpp, packaging_cost_per_package,
                subtotal, hpp_total, product_price_history_id, hpp_basis
             )
             VALUES ($1, $2, 3, 10000.00, 4000.00, 0.00, 30000.00, 12000.00, $3, 'CURRENT_PRODUCT')`,
            [sale1Id, prodAId, prodAPriceHistoryId]
        );

        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, period_id, transaction_date, transaction_at, timing_basis, payment_method,
                total_amount, status, created_by
             )
             VALUES ($1, 'POS', $2, $3, '2026-12-05', '2026-12-05T05:00:00Z', 'EXACT', 'QRIS',
                     120000.00, 'POSTED', $4)`,
            [sale2Id, eventChannelId, periodId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.sale_items (
                sale_id, product_id, quantity, unit_price, unit_hpp, packaging_cost_per_package,
                subtotal, hpp_total, product_price_history_id, hpp_basis
             )
             VALUES ($1, $2, 2, 10000.00, 4000.00, 0.00, 20000.00, 8000.00, $3, 'CURRENT_PRODUCT')`,
            [sale2Id, prodAId, prodAPriceHistoryId]
        );
        const sbSaleItemId = randomUUID();
        await pool.query(
            `INSERT INTO public.sale_items (
                id, sale_id, snackbox_id, quantity, unit_price, unit_hpp, packaging_cost_per_package,
                subtotal, hpp_total, snackbox_version_id, composition_basis, hpp_basis
             )
             VALUES ($1, $2, $3, 4, 25000.00, 13000.00, 2000.00, 100000.00, 52000.00, $4, 'CURRENT_SNACKBOX', 'COMPONENT_SNAPSHOT')`,
            [sbSaleItemId, sale2Id, snackboxId, snackboxVersionId]
        );
        await pool.query(
            `INSERT INTO public.sale_item_components (
                sale_item_id, product_id, quantity_per_package, unit_hpp, price_history_id, hpp_basis
             )
             VALUES
                ($1, $2, 2, 4000.00, $4, 'CURRENT_PRODUCT'),
                ($1, $3, 1, 3000.00, $5, 'CURRENT_PRODUCT')`,
            [sbSaleItemId, prodAId, prodBId, prodAPriceHistoryId, prodBPriceHistoryId]
        );

        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, period_id, transaction_date, transaction_at, timing_basis, payment_method,
                total_amount, status, created_by
             )
             VALUES ($1, 'POS', $2, $3, '2026-12-05', '2026-12-05T06:00:00Z', 'EXACT', 'TUNAI',
                     30000.00, 'POSTED', $4)`,
            [sale2bId, eventChannelId, periodId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.sale_items (
                sale_id, product_id, quantity, unit_price, unit_hpp, packaging_cost_per_package,
                subtotal, hpp_total, product_price_history_id, hpp_basis
             )
             VALUES ($1, $2, 3, 10000.00, 4000.00, 0.00, 30000.00, 12000.00, $3, 'CURRENT_PRODUCT')`,
            [sale2bId, prodAId, prodAPriceHistoryId]
        );

        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, transaction_date, transaction_at, timing_basis, payment_method,
                total_amount, status, created_by, voided_by, voided_at, void_reason
             )
             VALUES ($1, 'MANUAL', $2, '2026-12-06', NULL, 'DATE_ONLY', 'TUNAI',
                     10000.00, 'VOID', $3, $3, '2026-12-06T03:00:00Z', 'Batal uji DS')`,
            [sale3Id, onlineChannelId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.sale_items (
                sale_id, product_id, quantity, unit_price, unit_hpp, packaging_cost_per_package,
                subtotal, hpp_total, product_price_history_id, hpp_basis
             )
             VALUES ($1, $2, 1, 10000.00, 4000.00, 0.00, 10000.00, 4000.00, $3, 'CURRENT_PRODUCT')`,
            [sale3Id, prodAId, prodAPriceHistoryId]
        );

        // Expense categories & expenses
        expenseCatOpId = randomUUID();
        expenseCatUnclassifiedId = randomUUID();
        createdExpenseCategoryIds.push(expenseCatOpId, expenseCatUnclassifiedId);
        await pool.query(
            `INSERT INTO public.expense_categories (id, name, report_treatment, is_active)
             VALUES
                ($1, $3, 'OPERATING_EXPENSE', true),
                ($2, $4, NULL, true)`,
            [
                expenseCatOpId,
                expenseCatUnclassifiedId,
                `${TEST_PREFIX}_Sewa Booth`,
                `${TEST_PREFIX}_Belum Diklasifikasi`,
            ]
        );

        const exp1Id = randomUUID();
        const exp2Id = randomUUID();
        const exp3Id = randomUUID();
        createdExpenseIds.push(exp1Id, exp2Id, exp3Id);
        await pool.query(
            `INSERT INTO public.expenses (
                id, category_id, transaction_date, amount, payment_method, description, period_id, status, created_by
             )
             VALUES ($1, $2, '2026-12-05', 45000.00, 'TRANSFER', 'Booth harian', $3, 'POSTED', $4)`,
            [exp1Id, expenseCatOpId, periodId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.expenses (
                id, category_id, transaction_date, amount, payment_method, description, branch_id, status, created_by
             )
             VALUES ($1, $2, '2026-12-06', 15000.00, 'TUNAI', 'Biaya antar', $3, 'POSTED', $4)`,
            [exp2Id, expenseCatUnclassifiedId, branchId, ownerUserId]
        );
        await pool.query(
            `INSERT INTO public.expenses (
                id, category_id, transaction_date, amount, payment_method, description, status,
                created_by, voided_by, voided_at, void_reason
             )
             VALUES ($1, $2, '2026-12-06', 99000.00, 'TUNAI', 'Salah catat', 'VOID',
                     $3, $3, '2026-12-06T04:00:00Z', 'VOID uji DS')`,
            [exp3Id, expenseCatOpId, ownerUserId]
        );
    });

    afterEach(async () => {
        while (activeRaceCleanupFns.length > 0) {
            const fn = activeRaceCleanupFns.pop();
            try {
                await fn();
            } catch {}
        }
    });

    after(async () => {
        try {
            while (activeRaceCleanupFns.length > 0) {
                const fn = activeRaceCleanupFns.pop();
                try {
                    await fn();
                } catch {}
            }
            if (closeMainServer) {
                await closeMainServer().catch(() => {});
            }

            if (createdUserIds.length > 0 || createdCredentialIds.length > 0) {
                const allEntityIds = [
                    ...createdCredentialIds,
                    ...createdEventIds,
                    ...createdPeriodIds,
                    ...createdSaleIds,
                    ...createdExpenseIds,
                ];
                await pool.query(
                    `DELETE FROM public.audit_logs
                     WHERE actor_id = ANY($1::uuid[])
                        OR entity_id = ANY($2::uuid[])`,
                    [createdUserIds, allEntityIds]
                );
            }
            if (createdCredentialIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.service_credentials WHERE id = ANY($1::uuid[])`,
                    [createdCredentialIds]
                );
            }
            if (createdSaleIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.sale_item_components
                     WHERE sale_item_id IN (SELECT id FROM public.sale_items WHERE sale_id = ANY($1::uuid[]))`,
                    [createdSaleIds]
                );
            }
            if (createdDailyStockIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.stock_history WHERE daily_stock_id = ANY($1::uuid[])`,
                    [createdDailyStockIds]
                );
            }
            if (createdDeliveryIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.stock_delivery_items WHERE delivery_id = ANY($1::uuid[])`,
                    [createdDeliveryIds]
                );
                await pool.query(
                    `DELETE FROM public.stock_deliveries WHERE id = ANY($1::uuid[])`,
                    [createdDeliveryIds]
                );
            }
            if (createdSaleIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.sale_items WHERE sale_id = ANY($1::uuid[])`,
                    [createdSaleIds]
                );
                await pool.query(
                    `DELETE FROM public.sales WHERE id = ANY($1::uuid[])`,
                    [createdSaleIds]
                );
            }
            if (createdDailyStockIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.event_daily_stocks WHERE id = ANY($1::uuid[])`,
                    [createdDailyStockIds]
                );
            }
            if (createdExpenseIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.expenses WHERE id = ANY($1::uuid[])`,
                    [createdExpenseIds]
                );
            }
            if (createdExpenseCategoryIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.expense_categories WHERE id = ANY($1::uuid[])`,
                    [createdExpenseCategoryIds]
                );
            }
            if (createdPeriodIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.event_periods WHERE id = ANY($1::uuid[])`,
                    [createdPeriodIds]
                );
            }
            if (createdEventIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.events WHERE id = ANY($1::uuid[])`,
                    [createdEventIds]
                );
            }
            if (createdBranchIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.consignment_branches WHERE id = ANY($1::uuid[])`,
                    [createdBranchIds]
                );
            }
            if (createdPartnerIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.consignment_partners WHERE id = ANY($1::uuid[])`,
                    [createdPartnerIds]
                );
            }
            if (createdChannelIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])`,
                    [createdChannelIds]
                );
            }
            if (createdSnackboxIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.snackbox_version_items
                     WHERE snackbox_version_id IN (
                         SELECT id FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])
                     )`,
                    [createdSnackboxIds]
                );
                await pool.query(
                    `DELETE FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])`,
                    [createdSnackboxIds]
                );
                await pool.query(
                    `DELETE FROM public.snackbox_items WHERE snackbox_id = ANY($1::uuid[])`,
                    [createdSnackboxIds]
                );
                await pool.query(
                    `DELETE FROM public.snackboxes WHERE id = ANY($1::uuid[])`,
                    [createdSnackboxIds]
                );
            }
            if (createdProductIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])`,
                    [createdProductIds]
                );
                await pool.query(
                    `DELETE FROM public.products WHERE id = ANY($1::uuid[])`,
                    [createdProductIds]
                );
            }
            if (createdCategoryIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])`,
                    [createdCategoryIds]
                );
            }
            if (createdUserIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])`,
                    [createdUserIds]
                );
                await pool.query(
                    `DELETE FROM public.users WHERE id = ANY($1::uuid[])`,
                    [createdUserIds]
                );
            }
        } finally {
            await pool.end().catch(() => {});
        }
    });

    it('1. Enforces SUPERADMIN-only pre-validation RBAC & credential lifecycle (no hash/secret leaks)', async () => {
        // Unauthenticated -> 401
        const unauthList = await apiJson('/api/v1/service-credentials');
        assert.equal(unauthList.res.status, 401);

        // ADMIN and SPG get 403 BEFORE validation (invalid UUID, invalid query, non-JSON body)
        for (const roleCookie of [adminCookie, spgCookie]) {
            const getBadUuid = await apiJson('/api/v1/service-credentials/not-a-uuid', {
                cookie: roleCookie,
            });
            assert.equal(getBadUuid.res.status, 403);

            const postNonJson = await apiJson('/api/v1/service-credentials', {
                method: 'POST',
                cookie: roleCookie,
                headers: { 'Content-Type': 'text/plain' },
                body: 'plain text',
            });
            assert.equal(postNonJson.res.status, 403);

            const forecastForbidden = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: roleCookie,
                headers: { 'Content-Type': 'text/plain' },
                body: 'plain text',
            });
            assert.equal(forecastForbidden.res.status, 403);
        }

        // SUPERADMIN past / over-max expires_at rejected with 400
        const pastRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: 'Expired', expires_at: '2020-01-01T00:00:00Z' },
        });
        assert.equal(pastRes.res.status, 400);

        const tooFarRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: {
                label: 'Too Far',
                expires_at: new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString(),
            },
        });
        assert.equal(tooFarRes.res.status, 400);

        // SUPERADMIN creates credential -> 201 + plaintext shown once + no-store
        const createRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_Colab Pipeline`, expires_in_days: 30 },
        });
        assert.equal(createRes.res.status, 201);
        assert.equal(createRes.res.headers.get('cache-control'), 'no-store');
        const createdCred = createRes.json.data.service_credential;
        const rawToken = createRes.json.data.token;
        createdCredentialIds.push(createdCred.id);
        assert.match(rawToken, SERVICE_TOKEN_REGEX);
        assert.equal(createdCred.scope, 'DS_READ');
        assert.equal(createdCred.status, 'ACTIVE');
        assert.equal('token_hash' in createdCred, false);

        // Verify DB stored SHA-256 hash only & audit log has zero secret/hash
        const { rows: [dbRow] } = await pool.query(
            `SELECT token_hash FROM public.service_credentials WHERE id = $1`,
            [createdCred.id]
        );
        assert.notEqual(dbRow.token_hash, rawToken);
        assert.match(dbRow.token_hash, /^[0-9a-f]{64}$/);

        const { rows: auditRows } = await pool.query(
            `SELECT action, after_data FROM public.audit_logs
             WHERE entity_type = 'SERVICE_CREDENTIAL' AND entity_id = $1`,
            [createdCred.id]
        );
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0].action, 'SERVICE_CREDENTIAL_CREATED');
        assert.equal('token_hash' in auditRows[0].after_data, false);
        assert.equal('token' in auditRows[0].after_data, false);

        // List & Get detail never return token or token_hash
        const listRes = await apiJson('/api/v1/service-credentials?status=ACTIVE&search=Colab', {
            cookie: ownerCookie,
        });
        assert.equal(listRes.res.status, 200);
        const found = listRes.json.data.items.find((c) => c.id === createdCred.id);
        assert.ok(found);
        assert.equal('token' in found, false);
        assert.equal('token_hash' in found, false);

        const detailRes = await apiJson(`/api/v1/service-credentials/${createdCred.id}`, {
            cookie: ownerCookie,
        });
        assert.equal(detailRes.res.status, 200);
        assert.equal('token_hash' in detailRes.json.data.service_credential, false);

        // Revoke once -> 200, second time -> 409
        const revokeRes = await apiJson(`/api/v1/service-credentials/${createdCred.id}/revoke`, {
            method: 'POST',
            cookie: ownerCookie,
            body: { reason: 'Rotasi berkala' },
        });
        assert.equal(revokeRes.res.status, 200);
        assert.equal(revokeRes.json.data.service_credential.status, 'REVOKED');

        const doubleRevokeRes = await apiJson(`/api/v1/service-credentials/${createdCred.id}/revoke`, {
            method: 'POST',
            cookie: ownerCookie,
        });
        assert.equal(doubleRevokeRes.res.status, 409);
    });

    it('2. Enforces complete browser-vs-service auth isolation, last_used_at update & rate limiting', async () => {
        const createRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_Auth Isolation`, expires_in_days: 30 },
        });
        assert.equal(createRes.res.status, 201);
        const credId = createRes.json.data.service_credential.id;
        const activeToken = createRes.json.data.token;
        createdCredentialIds.push(credId);

        // Browser SUPERADMIN session cookie CANNOT access /api/v1/ds/*
        const cookieOnDs = await apiJson('/api/v1/ds/sales-items', {
            cookie: ownerCookie,
        });
        assert.equal(cookieOnDs.res.status, 401);

        // Service token CANNOT access browser/owner/internal admin routes
        for (const path of [
            '/api/v1/users',
            '/api/v1/audit-logs',
            '/api/v1/chat-sessions',
            '/api/v1/service-credentials',
        ]) {
            const dsOnAdmin = await apiJson(path, {
                headers: { Authorization: `Bearer ${activeToken}` },
            });
            assert.equal(dsOnAdmin.res.status, 401);
        }

        // Valid Authorization: Bearer and X-Service-Token both succeed & update last_used_at
        const bearerOk = await apiJson('/api/v1/ds/catalog', {
            headers: { Authorization: `Bearer ${activeToken}` },
        });
        assert.equal(bearerOk.res.status, 200);
        assert.equal(bearerOk.res.headers.get('cache-control'), 'no-store');

        const xHeaderOk = await apiJson('/api/v1/ds/catalog', {
            headers: { 'X-Service-Token': activeToken },
        });
        assert.equal(xHeaderOk.res.status, 200);

        const detailAfterUse = await apiJson(`/api/v1/service-credentials/${credId}`, {
            cookie: ownerCookie,
        });
        assert.ok(detailAfterUse.json.data.service_credential.last_used_at);

        // Conflicting headers, query-string token, malformed token, POST to /api/v1/ds -> rejected
        const conflicting = await apiJson('/api/v1/ds/catalog', {
            headers: {
                Authorization: `Bearer ${activeToken}`,
                'X-Service-Token': `ak_ds_${'0'.repeat(64)}`,
            },
        });
        assert.equal(conflicting.res.status, 401);

        const queryToken = await apiJson(`/api/v1/ds/catalog?token=${activeToken}`);
        assert.equal(queryToken.res.status, 401);

        const postReadOnly = await apiJson('/api/v1/ds/sales-items', {
            method: 'POST',
            headers: { Authorization: `Bearer ${activeToken}` },
            body: {},
        });
        assert.equal(postReadOnly.res.status, 404);

        // Expired token & revoked token -> uniform 401
        const expiredCredId = randomUUID();
        const expiredRaw = `ak_ds_${'d'.repeat(64)}`;
        createdCredentialIds.push(expiredCredId);
        await pool.query(
            `INSERT INTO public.service_credentials (
                id, label, token_hash, scope, created_by, expires_at, created_at
             )
             VALUES ($1, $2, $3, 'DS_READ', $4, now() - interval '1 hour', now() - interval '2 hours')`,
            [expiredCredId, `${TEST_PREFIX}_Expired`, hashServiceToken(expiredRaw), ownerUserId]
        );

        const expiredAttempt = await apiJson('/api/v1/ds/catalog', {
            headers: { Authorization: `Bearer ${expiredRaw}` },
        });
        assert.equal(expiredAttempt.res.status, 401);

        await apiJson(`/api/v1/service-credentials/${credId}/revoke`, {
            method: 'POST',
            cookie: ownerCookie,
        });
        const revokedAttempt = await apiJson('/api/v1/ds/catalog', {
            headers: { Authorization: `Bearer ${activeToken}` },
        });
        assert.equal(revokedAttempt.res.status, 401);
        assert.equal(revokedAttempt.json.message, expiredAttempt.json.message);

        // Dedicated rate limiter app verifies 429 + Retry-After
        const limitedApp = appModule.createApp({
            dsReadRateLimiter: createDsReadRateLimiter({
                windowMs: 60000,
                maxPerKey: 2,
                maxPerIp: 10,
            }),
        });
        const limitedServer = await new Promise((resolve) => {
            const s = limitedApp.listen(0, '127.0.0.1', () => resolve(s));
        });
        activeRaceCleanupFns.push(async () => closeServer(limitedServer));
        const limitedUrl = `http://127.0.0.1:${limitedServer.address().port}`;

        const freshCredRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_RateLimit`, expires_in_days: 7 },
        });
        createdCredentialIds.push(freshCredRes.json.data.service_credential.id);
        const rlToken = freshCredRes.json.data.token;

        assert.equal(
            (await apiJson('/api/v1/ds/catalog', { targetUrl: limitedUrl, headers: { 'X-Service-Token': rlToken } })).res.status,
            200
        );
        assert.equal(
            (await apiJson('/api/v1/ds/catalog', { targetUrl: limitedUrl, headers: { 'X-Service-Token': rlToken } })).res.status,
            200
        );
        const blocked = await apiJson('/api/v1/ds/catalog', {
            targetUrl: limitedUrl,
            headers: { 'X-Service-Token': rlToken },
        });
        assert.equal(blocked.res.status, 429);
        assert.ok(blocked.res.headers.get('retry-after'));
    });

    it('3. Serves curated GET /api/v1/ds/sales-items with D8 snackbox expansion, exact reconciliation & zero PII', async () => {
        const credRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_Sales Dataset`, expires_in_days: 7 },
        });
        createdCredentialIds.push(credRes.json.data.service_credential.id);
        const dsToken = credRes.json.data.token;

        // Default include_void=false filtered to our test dates
        const { res, json } = await apiJson(
            `/api/v1/ds/sales-items?from_date=2026-12-04&to_date=2026-12-06&product_id=${prodAId}`,
            { headers: { Authorization: `Bearer ${dsToken}` } }
        );
        assert.equal(res.status, 200);
        // Querying product_id=prodAId returns Sale 1 PRODUCT, Sale 2 PRODUCT, Sale 2 PACKAGE_COMPONENT (prodA), & Sale 2b PRODUCT
        const ourProductLines = json.data.items.filter((item) => createdSaleIds.includes(item.sale_id));
        assert.equal(ourProductLines.length, 4);

        // Fetch all line types for our seeded date range
        const allRes = await apiJson(
            `/api/v1/ds/sales-items?from_date=2026-12-04&to_date=2026-12-06&limit=500`,
            { headers: { Authorization: `Bearer ${dsToken}` } }
        );
        assert.equal(allRes.res.status, 200);
        const allKeys = collectObjectKeys(allRes.json);
        for (const forbiddenKey of FORBIDDEN_PII_SECRET_KEYS) {
            assert.equal(allKeys.has(forbiddenKey), false, `Forbidden key leaked: ${forbiddenKey}`);
        }
        const serializedAll = JSON.stringify(allRes.json);
        assert.equal(serializedAll.includes('Rahasia'), false);
        assert.equal(serializedAll.includes('081299998888'), false);

        const ourLines = allRes.json.data.items.filter((i) => createdSaleIds.includes(i.sale_id));
        // Sale 1 (1 PRODUCT) + Sale 2 (1 PRODUCT + 1 SNACKBOX + 2 PACKAGE_COMPONENT) + Sale 2b (1 PRODUCT) = 6 rows (Sale 3 VOID excluded)
        assert.equal(ourLines.length, 6);

        const pkgComponents = ourLines.filter((l) => l.line_type === 'PACKAGE_COMPONENT');
        assert.equal(pkgComponents.length, 2);
        const compA = pkgComponents.find((l) => l.product_id === prodAId);
        const compB = pkgComponents.find((l) => l.product_id === prodBId);
        const prodLineA = ourLines.find((l) => l.line_type === 'PRODUCT' && l.product_id === prodAId);
        const snackboxLine = ourLines.find((l) => l.line_type === 'SNACKBOX');
        assert.equal(prodLineA.product_code, 'P001');
        assert.equal(snackboxLine.product_code, null);
        assert.equal(compA.product_code, 'P001');
        assert.equal(compA.quantity, 8);
        assert.equal(compA.quantity_per_package, 2);
        assert.equal(compA.revenue, '0.00');
        assert.equal(compA.hpp_total, '0.00');
        assert.equal(compA.gross_profit, '0.00');
        assert.equal(compA.component_hpp_reference, '32000.00');

        assert.equal(compB.product_code, null);
        assert.equal(compB.quantity, 4);
        assert.equal(compB.revenue, '0.00');
        assert.equal(compB.hpp_total, '0.00');
        assert.equal(compB.component_hpp_reference, '12000.00');

        // Exact financial reconciliation with zero double counting across all line_types!
        const totalRevenueCents = ourLines.reduce(
            (sum, row) => sum + BigInt(row.revenue.replace('.', '')),
            0n
        );
        const totalHppCents = ourLines.reduce(
            (sum, row) => sum + BigInt(row.hpp_total.replace('.', '')),
            0n
        );
        assert.equal(totalRevenueCents, 18000000n); // 180000.00
        assert.equal(totalHppCents, 8400000n); // 84000.00

        // include_void=true includes Sale 3
        const withVoid = await apiJson(
            `/api/v1/ds/sales-items?from_date=2026-12-04&to_date=2026-12-06&include_void=true&limit=500`,
            { headers: { Authorization: `Bearer ${dsToken}` } }
        );
        assert.equal(withVoid.res.status, 200);
        const voidLines = withVoid.json.data.items.filter(
            (i) => createdSaleIds.includes(i.sale_id) && i.sale_status === 'VOID'
        );
        assert.equal(voidLines.length, 1);
        assert.equal(collectObjectKeys(withVoid.json).has('void_reason'), false);
    });

    it('4. Serves curated GET /api/v1/ds/daily-stocks, expenses, and catalog cleanly', async () => {
        const credRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_Other Datasets`, expires_in_days: 7 },
        });
        createdCredentialIds.push(credRes.json.data.service_credential.id);
        const dsToken = credRes.json.data.token;

        // daily-stocks
        const stockRes = await apiJson(`/api/v1/ds/daily-stocks?period_id=${periodId}`, {
            headers: { 'X-Service-Token': dsToken },
        });
        assert.equal(stockRes.res.status, 200);
        assert.equal(stockRes.json.data.items.length, 1);
        const stockItem = stockRes.json.data.items[0];
        assert.equal(stockItem.product_code, 'P001');
        assert.equal(stockItem.allocated_stock, 15);
        assert.equal(stockItem.received_stock, 15);
        assert.equal(stockItem.sold_quantity, 5);
        assert.equal(stockItem.manual_adjustment_available, -3);
        assert.equal(stockItem.remaining_stock, 19);
        assert.equal(stockItem.sell_through_pct, 33.33);
        assert.equal(stockItem.sales_revenue, '50000.00');
        assert.equal(stockItem.sales_hpp, '20000.00');
        assert.equal(collectObjectKeys(stockRes.json).has('actor_id'), false);

        // expenses: UNCLASSIFIED filter + include_void
        const unclassifiedRes = await apiJson(
            `/api/v1/ds/expenses?branch_id=${branchId}&report_treatment=UNCLASSIFIED`,
            { headers: { 'X-Service-Token': dsToken } }
        );
        assert.equal(unclassifiedRes.res.status, 200);
        assert.equal(unclassifiedRes.json.data.items.length, 1);
        assert.equal(unclassifiedRes.json.data.items[0].is_unclassified, true);
        assert.equal(unclassifiedRes.json.data.items[0].scope_kind, 'CONSIGNMENT');
        assert.equal(unclassifiedRes.json.data.items[0].amount, '15000.00');

        const expVoidRes = await apiJson(
            `/api/v1/ds/expenses?category_id=${expenseCatOpId}&include_void=true`,
            { headers: { 'X-Service-Token': dsToken } }
        );
        assert.equal(expVoidRes.res.status, 200);
        assert.equal(expVoidRes.json.data.items.length, 2);
        const expKeys = collectObjectKeys(expVoidRes.json);
        for (const forbiddenKey of FORBIDDEN_PII_SECRET_KEYS) {
            assert.equal(expKeys.has(forbiddenKey), false);
        }

        // catalog
        const catRes = await apiJson('/api/v1/ds/catalog?include_inactive=true', {
            headers: { 'X-Service-Token': dsToken },
        });
        assert.equal(catRes.res.status, 200);
        const dsProdA = catRes.json.data.products.find((p) => p.id === prodAId);
        const dsProdB = catRes.json.data.products.find((p) => p.id === prodBId);
        assert.equal(dsProdA.product_code, 'P001');
        assert.equal(dsProdB.product_code, null);
        const sb = catRes.json.data.snackboxes.find((s) => s.id === snackboxId);
        assert.ok(sb);
        assert.equal(sb.components.length, 2);
        assert.equal(sb.components.find((c) => c.product_id === prodAId).product_code, 'P001');
        assert.equal(sb.components.find((c) => c.product_id === prodBId).product_code, null);
        assert.equal(collectObjectKeys(catRes.json).has('changed_by'), false);

        const dsTooWide = await apiJson('/api/v1/ds/sales-items?from_date=2024-01-01&to_date=2026-01-02', {
            headers: { 'X-Service-Token': dsToken },
        });
        assert.equal(dsTooWide.res.status, 400);

        const dsTooDeep = await apiJson('/api/v1/ds/daily-stocks?page=201&limit=500', {
            headers: { 'X-Service-Token': dsToken },
        });
        assert.equal(dsTooDeep.res.status, 400);
    });

    it('5. Computes W-TUE Transmart features and proxies POST /api/v1/forecasts/demand securely (200/404/503/504/502)', async () => {
        const p015Id = randomUUID();
        const extraSaleIds = [];
        let p015PriceHistoryId;
        const cSeed = await pool.connect();
        try {
            await cSeed.query('BEGIN');
            await cSeed.query(`SELECT set_config('app.current_actor_id', $1, true)`, [ownerUserId]);
            await cSeed.query(
                `INSERT INTO public.products (
                    id, product_category_id, product_code, name, retail_price, hpp, is_active, can_sell_individually, is_published
                 )
                 VALUES ($1, $2, 'P015', $3, 15000.00, 6000.00, true, true, true)`,
                [p015Id, productCategoryId, `${TEST_PREFIX}_Bolen Forecast`]
            );
            const ph = await cSeed.query(
                `SELECT id FROM public.product_price_histories WHERE product_id = $1`,
                [p015Id]
            );
            p015PriceHistoryId = ph.rows[0].id;
            await cSeed.query('COMMIT');
        } catch (err) {
            await cSeed.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            cSeed.release();
        }

        // Seed CONSIGNMENT sales across W-TUE lags for as_of_date = 2026-12-08 (W3 = Dec 2..8):
        // lag_2 (Nov 25..Dec 1): 6, lag_3 (Nov 18..24): 10, lag_4 (Nov 11..17): 6, lag_5 (Nov 4..10): 8
        // Plus noise to exclude: VOID consignment sale (99) & W3/lag_1 consignment sale (77)
        const seededSales = [
            { channel: consignmentChannelId, branch: branchId, period: null, date: '2026-11-26', qty: 6, status: 'POSTED' },
            { channel: consignmentChannelId, branch: branchId, period: null, date: '2026-11-20', qty: 10, status: 'POSTED' },
            { channel: consignmentChannelId, branch: branchId, period: null, date: '2026-11-12', qty: 6, status: 'POSTED' },
            { channel: consignmentChannelId, branch: branchId, period: null, date: '2026-11-05', qty: 8, status: 'POSTED' },
            { channel: consignmentChannelId, branch: branchId, period: null, date: '2026-11-27', qty: 99, status: 'VOID' },
            { channel: consignmentChannelId, branch: branchId, period: null, date: '2026-12-05', qty: 77, status: 'POSTED' },
            { channel: eventChannelId, branch: null, period: periodId, date: '2026-11-26', qty: 55, status: 'POSTED' },
        ];
        for (const s of seededSales) {
            const sId = randomUUID();
            extraSaleIds.push(sId);
            await pool.query(
                `INSERT INTO public.sales (
                    id, entry_mode, channel_id, branch_id, period_id, transaction_date, transaction_at,
                    timing_basis, payment_method, total_amount, status, created_by, voided_by, voided_at, void_reason
                 )
                 VALUES ($1, 'MANUAL', $2, $3, $4, $5::date, NULL, 'DATE_ONLY', 'TRANSFER',
                         $6, $7::public.financial_status, $8, $9, $10, $11)`,
                [
                    sId,
                    s.channel,
                    s.branch,
                    s.period,
                    s.date,
                    s.qty * 15000,
                    s.status,
                    ownerUserId,
                    s.status === 'VOID' ? ownerUserId : null,
                    s.status === 'VOID' ? '2026-11-27T05:00:00Z' : null,
                    s.status === 'VOID' ? 'Void forecast fixture' : null,
                ]
            );
            await pool.query(
                `INSERT INTO public.sale_items (
                    sale_id, product_id, quantity, unit_price, unit_hpp, packaging_cost_per_package,
                    subtotal, hpp_total, product_price_history_id, hpp_basis
                 )
                 VALUES ($1, $2, $3, 15000.00, 6000.00, 0.00, $4, $5, $6, 'CURRENT_PRODUCT')`,
                [sId, p015Id, s.qty, s.qty * 15000, s.qty * 6000, p015PriceHistoryId]
            );
        }

        try {
            let capturedBody = null;
            const goodApp = appModule.createApp({
                dsForecastClient: createDsForecastClient({
                    dsConfig: loadDsConfig({
                        DS_SERVICE_BASE_URL: 'https://ds.internal.local',
                        DS_SERVICE_API_KEY: 'secret-key',
                    }),
                    fetchFn: async (_url, init) => {
                        capturedBody = JSON.parse(init.body);
                        return {
                            status: 200,
                            headers: { get: () => null },
                            text: async () =>
                                JSON.stringify({
                                    success: true,
                                    model_name: 'Adaptive50+Ridge(a=50.0) log1p',
                                    model_version: '1.1.0',
                                    predictions: [
                                        {
                                            product_id: 'P015',
                                            eligible: true,
                                            prediction_mode: 'ml_adaptive_ridge_fs02',
                                            predicted_weekly_qty_w4: 10.5,
                                            lower_bound_p10: 4.3,
                                            upper_bound_p90: 15.8,
                                            note: 'Estimasi penjualan tercatat pekan W4.',
                                        },
                                        {
                                            product_id: 'P001',
                                            eligible: false,
                                            prediction_mode: 'historical_median_fallback',
                                            predicted_weekly_qty_w4: 7,
                                            lower_bound_p10: 2.68,
                                            upper_bound_p90: 10.71,
                                            note: 'SKU di luar cakupan ML (19 pekan histori).',
                                        },
                                    ],
                                }),
                        };
                    },
                }),
            });
            const goodServer = await new Promise((resolve) => {
                const s = goodApp.listen(0, '127.0.0.1', () => resolve(s));
            });
            activeRaceCleanupFns.push(async () => closeServer(goodServer));
            const goodUrl = `http://127.0.0.1:${goodServer.address().port}`;

            const okRes = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: goodUrl,
                body: {
                    as_of_date: '2026-12-08',
                    product_ids: [p015Id, prodBId, prodAId],
                    partner_id: partnerId,
                },
            });
            assert.equal(okRes.res.status, 200);
            assert.equal(okRes.res.headers.get('cache-control'), 'no-store');
            assert.deepEqual(capturedBody, {
                records: [
                    { product_id: 'P015', lag_2: 6, lag_3: 10, rolling_mean_4: 7.5 },
                    { product_id: 'P001', lag_2: null, lag_3: null, rolling_mean_4: null },
                ],
            });
            assert.equal(okRes.json.data.target_week_start, '2026-12-09');
            assert.equal(okRes.json.data.target_week_end, '2026-12-15');
            assert.equal(okRes.json.data.predictions.length, 3);
            assert.equal(okRes.json.data.predictions[0].product_id, p015Id);
            assert.equal(okRes.json.data.predictions[0].product_code, 'P015');
            assert.ok(typeof okRes.json.data.predictions[0].category_name === 'string');
            assert.equal(okRes.json.data.predictions[0].predicted_weekly_qty_w4, 10.5);
            assert.equal(okRes.json.data.predictions[0].recent_weekly_history.length, 4);
            assert.equal(okRes.json.data.predictions[1].product_id, prodBId);
            assert.equal(okRes.json.data.predictions[1].product_code, null);
            assert.equal(okRes.json.data.predictions[1].prediction_mode, 'not_supported_unknown_sku');
            assert.deepEqual(okRes.json.data.predictions[1].recent_weekly_history, []);
            assert.equal(okRes.json.data.predictions[2].product_id, prodAId);
            assert.equal(okRes.json.data.predictions[2].predicted_weekly_qty_w4, 7);
            assert.equal(okRes.json.data.summary.total_predicted_qty, 17.5);
            assert.equal(okRes.json.data.summary.eligible_count, 1);
            assert.equal(okRes.json.data.summary.fallback_count, 1);
            assert.equal(okRes.json.data.summary.unsupported_count, 1);
            assert.equal(okRes.json.data.summary.top_sku.product_id, p015Id);
            assert.equal(okRes.json.data.cache_hit, false);
            assert.equal(okRes.json.data.stale, false);

            // Second identical call (even with reversed product_ids) -> exact DB cache hit without calling upstream
            const cachedRes = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: goodUrl,
                body: {
                    as_of_date: '2026-12-08',
                    product_ids: [prodAId, prodBId, p015Id],
                    partner_id: partnerId,
                },
            });
            assert.equal(cachedRes.res.status, 200);
            assert.equal(cachedRes.json.data.cache_hit, true);
            assert.equal(cachedRes.json.data.stale, false);
            assert.equal(cachedRes.json.data.generated_at, okRes.json.data.generated_at);
            assert.equal(cachedRes.json.data.predictions[0].product_id, prodAId);
            assert.equal(cachedRes.json.data.predictions[2].product_id, p015Id);

            // Same scope with failing upstream + force_refresh -> graceful fallback (200, stale=true)
            const fallbackApp = appModule.createApp({
                dsForecastClient: createDsForecastClient({
                    dsConfig: loadDsConfig({
                        DS_SERVICE_BASE_URL: 'https://ds.internal.local',
                        DS_SERVICE_API_KEY: 'secret-key',
                    }),
                    fetchFn: async () => {
                        const err = new Error('timeout https://ds.internal.local');
                        err.name = 'TimeoutError';
                        throw err;
                    },
                }),
            });
            const fallbackServer = await new Promise((resolve) => {
                const s = fallbackApp.listen(0, '127.0.0.1', () => resolve(s));
            });
            activeRaceCleanupFns.push(async () => closeServer(fallbackServer));
            const fallbackRes = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: `http://127.0.0.1:${fallbackServer.address().port}`,
                body: {
                    as_of_date: '2026-12-08',
                    product_ids: [p015Id, prodBId, prodAId],
                    partner_id: partnerId,
                    force_refresh: true,
                },
            });
            assert.equal(fallbackRes.res.status, 200);
            assert.equal(fallbackRes.json.data.cache_hit, true);
            assert.equal(fallbackRes.json.data.stale, true);
            assert.equal(fallbackRes.json.data.generated_at, okRes.json.data.generated_at);
            assert.ok(
                fallbackRes.json.data.warnings.some((w) => w.includes('prediksi tersimpan terakhir'))
            );

            // Unknown product UUID -> 404
            const notFoundRes = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: goodUrl,
                body: {
                    as_of_date: '2026-12-08',
                    product_ids: ['99999999-9999-4999-8999-999999999999'],
                },
            });
            assert.equal(notFoundRes.res.status, 404);

            // Unconfigured isolated app (independent of .env) -> 503
            const unconfApp = appModule.createApp({
                dsConfig: loadDsConfig({}),
            });
            const unconfServer = await new Promise((resolve) => {
                const s = unconfApp.listen(0, '127.0.0.1', () => resolve(s));
            });
            activeRaceCleanupFns.push(async () => closeServer(unconfServer));
            const unconfRes = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: `http://127.0.0.1:${unconfServer.address().port}`,
                body: { as_of_date: '2026-12-08' },
            });
            assert.equal(unconfRes.res.status, 503);

            // Timeout -> 504
            const timeoutApp = appModule.createApp({
                dsForecastClient: createDsForecastClient({
                    dsConfig: loadDsConfig({
                        DS_SERVICE_BASE_URL: 'https://ds.internal.local',
                        DS_SERVICE_API_KEY: 'secret-key',
                    }),
                    fetchFn: async () => {
                        const err = new Error('timeout https://ds.internal.local');
                        err.name = 'TimeoutError';
                        throw err;
                    },
                }),
            });
            const timeoutServer = await new Promise((resolve) => {
                const s = timeoutApp.listen(0, '127.0.0.1', () => resolve(s));
            });
            activeRaceCleanupFns.push(async () => closeServer(timeoutServer));
            const timeoutRes = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: `http://127.0.0.1:${timeoutServer.address().port}`,
                body: { as_of_date: '2026-12-08', product_ids: [p015Id] },
            });
            assert.equal(timeoutRes.res.status, 504);
            assert.equal(timeoutRes.json.message.includes('ds.internal.local'), false);

            // Upstream 500 -> sanitized 502
            const errApp = appModule.createApp({
                dsForecastClient: createDsForecastClient({
                    dsConfig: loadDsConfig({
                        DS_SERVICE_BASE_URL: 'https://ds.internal.local',
                        DS_SERVICE_API_KEY: 'secret-key',
                    }),
                    fetchFn: async () => ({
                        status: 500,
                        headers: { get: () => null },
                        text: async () => 'Traceback secret-key',
                    }),
                }),
            });
            const errServer = await new Promise((resolve) => {
                const s = errApp.listen(0, '127.0.0.1', () => resolve(s));
            });
            activeRaceCleanupFns.push(async () => closeServer(errServer));
            const errRes = await apiJson('/api/v1/forecasts/demand', {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: `http://127.0.0.1:${errServer.address().port}`,
                body: { as_of_date: '2026-12-08', product_ids: [p015Id] },
            });
            assert.equal(errRes.res.status, 502);
            assert.equal(errRes.json.message.includes('secret-key'), false);
        } finally {
            await pool.query(`DELETE FROM public.forecast_snapshots WHERE partner_id = $1`, [partnerId]);
            await pool.query(`DELETE FROM public.sale_items WHERE sale_id = ANY($1::uuid[])`, [extraSaleIds]);
            await pool.query(`DELETE FROM public.sales WHERE id = ANY($1::uuid[])`, [extraSaleIds]);
            await pool.query(`DELETE FROM public.product_price_histories WHERE product_id = $1`, [p015Id]);
            await pool.query(`DELETE FROM public.products WHERE id = $1`, [p015Id]);
        }
    });

    it('6. Passes deterministic real PostgreSQL races (revoke, revoke vs auth, 23505 retry, REPEATABLE READ)', async () => {
        // 6A. Concurrent revoke
        const raceCredRes1 = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_Concurrent Revoke`, expires_in_days: 7 },
        });
        const raceCred1Id = raceCredRes1.json.data.service_credential.id;
        createdCredentialIds.push(raceCred1Id);

        const [rev1, rev2] = (
            await Promise.all([
                apiJson(`/api/v1/service-credentials/${raceCred1Id}/revoke`, {
                    method: 'POST',
                    cookie: ownerCookie,
                }),
                apiJson(`/api/v1/service-credentials/${raceCred1Id}/revoke`, {
                    method: 'POST',
                    cookie: ownerCookie,
                }),
            ])
        ).sort((a, b) => a.res.status - b.res.status);
        assert.deepEqual([rev1.res.status, rev2.res.status], [200, 409]);

        const { rows: revAuditRows } = await pool.query(
            `SELECT id FROM public.audit_logs
             WHERE entity_type = 'SERVICE_CREDENTIAL' AND entity_id = $1 AND action = 'SERVICE_CREDENTIAL_REVOKED'`,
            [raceCred1Id]
        );
        assert.equal(revAuditRows.length, 1);

        // 6B & 6D setup with non-mutating pool wrapper
        const raceAppName = `ak_ds_race_${Date.now()}`;
        const racePool = createRacePool(raceAppName);
        activeRaceCleanupFns.push(async () => {
            try {
                await waitWithTimeout(racePool.end(), 5000, 'tutup racePool ds');
            } catch {}
            await confirmTerminateRaceBackends(raceAppName);
        });

        let armRevokePause = false;
        const revokeLocked = createDeferred();
        const revokeRelease = createDeferred();

        let armSnapshotPause = false;
        const snapshotCounted = createDeferred();
        const snapshotRelease = createDeferred();

        const raceDb = {
            query: (sql, params) => racePool.query(sql, params),
            pool: {
                connect: async () => {
                    const client = await racePool.connect();
                    let pausedRevokeHere = false;
                    let pausedSnapshotHere = false;
                    return {
                        query: async (sql, params) => {
                            const res = await client.query(sql, params);
                            if (
                                armRevokePause &&
                                !pausedRevokeHere &&
                                /FROM public\.service_credentials sc[\s\S]*FOR UPDATE OF sc/i.test(sql)
                            ) {
                                armRevokePause = false;
                                pausedRevokeHere = true;
                                const {
                                    rows: [pidRow],
                                } = await client.query('SELECT pg_backend_pid() AS pid');
                                revokeLocked.resolve(pidRow.pid);
                                await revokeRelease.promise;
                            }
                            if (
                                armSnapshotPause &&
                                !pausedSnapshotHere &&
                                /SELECT COUNT\(\*\)::int AS total\s+FROM unified_lines/i.test(sql)
                            ) {
                                armSnapshotPause = false;
                                pausedSnapshotHere = true;
                                snapshotCounted.resolve();
                                await snapshotRelease.promise;
                            }
                            return res;
                        },
                        release: (err) => client.release(err),
                    };
                },
            },
        };

        const collidingCredRes = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_PreExisting For 23505`, expires_in_days: 7 },
        });
        createdCredentialIds.push(collidingCredRes.json.data.service_credential.id);
        const existingRawToken = collidingCredRes.json.data.token;
        const freshRawToken = `ak_ds_${'e'.repeat(64)}`;
        const tokenQueue = [existingRawToken, freshRawToken];

        const raceApp = appModule.createApp({
            db: raceDb,
            generateServiceToken: () => tokenQueue.shift() || `ak_ds_${'f'.repeat(64)}`,
        });
        const raceServer = await new Promise((resolve) => {
            const s = raceApp.listen(0, '127.0.0.1', () => resolve(s));
        });
        const raceUrl = `http://127.0.0.1:${raceServer.address().port}`;

        activeRaceCleanupFns.push(async () => {
            revokeRelease.resolve();
            snapshotRelease.resolve();
            try {
                await closeServer(raceServer);
            } catch {}
        });

        // 6B. Revoke vs DS Auth (pg_blocking_pids)
        const credForAuthRace = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            body: { label: `${TEST_PREFIX}_Auth vs Revoke`, expires_in_days: 7 },
        });
        const cred2Id = credForAuthRace.json.data.service_credential.id;
        const cred2Token = credForAuthRace.json.data.token;
        createdCredentialIds.push(cred2Id);

        armRevokePause = true;
        let revokePromise;
        let dsAuthPromise;
        try {
            revokePromise = apiJson(`/api/v1/service-credentials/${cred2Id}/revoke`, {
                method: 'POST',
                cookie: ownerCookie,
                targetUrl: raceUrl,
            });
            const revokeBlockerPid = await waitWithTimeout(
                revokeLocked.promise,
                4000,
                'revokeBlockerPid'
            );

            dsAuthPromise = apiJson('/api/v1/ds/catalog', {
                targetUrl: raceUrl,
                headers: { Authorization: `Bearer ${cred2Token}` },
            });
            await waitForBlockedBackend(raceAppName, revokeBlockerPid);
            revokeRelease.resolve();

            const [revokeOut, dsAuthOut] = await Promise.all([revokePromise, dsAuthPromise]);
            assert.equal(revokeOut.res.status, 200);
            assert.equal(dsAuthOut.res.status, 401);
        } finally {
            revokeRelease.resolve();
            await Promise.allSettled([revokePromise, dsAuthPromise].filter(Boolean));
        }

        // 6C. 23505 token_hash collision savepoint retry
        const retryCreate = await apiJson('/api/v1/service-credentials', {
            method: 'POST',
            cookie: ownerCookie,
            targetUrl: raceUrl,
            body: { label: `${TEST_PREFIX}_23505 Retry`, expires_in_days: 7 },
        });
        assert.equal(retryCreate.res.status, 201);
        assert.equal(retryCreate.json.data.token, freshRawToken);
        createdCredentialIds.push(retryCreate.json.data.service_credential.id);

        // 6D. REPEATABLE READ READ ONLY snapshot consistency across COUNT and SELECT
        armSnapshotPause = true;
        let dsSnapPromise;
        try {
            dsSnapPromise = apiJson(
                `/api/v1/ds/sales-items?from_date=2026-12-04&to_date=2026-12-06&product_id=${prodAId}&limit=500`,
                {
                    targetUrl: raceUrl,
                    headers: { Authorization: `Bearer ${retryCreate.json.data.token}` },
                }
            );
            await waitWithTimeout(snapshotCounted.promise, 4000, 'snapshotCounted');

            // Insert a committed POSTED sale from an independent connection while snapshot TX is paused
            const lateSaleId = randomUUID();
            createdSaleIds.push(lateSaleId);
            await pool.query(
                `INSERT INTO public.sales (
                    id, entry_mode, channel_id, transaction_date, transaction_at, timing_basis, payment_method,
                    total_amount, status, created_by
                 )
                 VALUES ($1, 'MANUAL', $2, '2026-12-06', NULL, 'DATE_ONLY', 'TUNAI',
                         10000.00, 'POSTED', $3)`,
                [lateSaleId, onlineChannelId, ownerUserId]
            );
            await pool.query(
                `INSERT INTO public.sale_items (
                    sale_id, product_id, quantity, unit_price, unit_hpp, packaging_cost_per_package,
                    subtotal, hpp_total, product_price_history_id, hpp_basis
                 )
                 VALUES ($1, $2, 1, 10000.00, 4000.00, 0.00, 10000.00, 4000.00, $3, 'CURRENT_PRODUCT')`,
                [lateSaleId, prodAId, prodAPriceHistoryId]
            );

            snapshotRelease.resolve();
            const dsSnapOut = await dsSnapPromise;
            assert.equal(dsSnapOut.res.status, 200);
            // Late sale must NOT appear in items, and total must match items length!
            assert.equal(
                dsSnapOut.json.data.items.some((item) => item.sale_id === lateSaleId),
                false
            );
            assert.equal(dsSnapOut.json.data.pagination.total, dsSnapOut.json.data.items.length);
        } finally {
            snapshotRelease.resolve();
            await Promise.allSettled([dsSnapPromise].filter(Boolean));
        }
    });
});
