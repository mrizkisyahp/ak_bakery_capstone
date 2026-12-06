const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_sale_corr_${Date.now()}`;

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

function raceSignal(abortController, timeoutMs = 5000) {
    return AbortSignal.any([abortController.signal, AbortSignal.timeout(timeoutMs)]);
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
        'pg_terminate_backend race'
    );

    const unconfirmed = rows.filter((row) => row.terminated !== true).map((row) => row.pid);
    if (unconfirmed.length > 0) {
        throw new Error(
            `Terminasi backend PostgreSQL belum terkonfirmasi untuk PID: ${unconfirmed.join(', ')}`
        );
    }

    const { rows: [remainingRow] } = await waitWithTimeout(
        pool.query(
            `SELECT count(*)::int AS remaining
             FROM pg_stat_activity
             WHERE application_name = $1
               AND pid <> pg_backend_pid()`,
            [applicationName]
        ),
        2000,
        'verifikasi sisa backend race'
    );

    if (remainingRow.remaining > 0) {
        throw new Error(
            `Masih ada ${remainingRow.remaining} backend race (${applicationName}) aktif di PostgreSQL`
        );
    }
}

async function waitForBlockedBackend(applicationName, timeoutMs = 4000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const { rows: [row] } = await pool.query(
            `SELECT count(*)::int AS blocked
             FROM pg_stat_activity
             WHERE application_name = $1
               AND pid <> pg_backend_pid()
               AND cardinality(pg_blocking_pids(pid)) > 0`,
            [applicationName]
        );
        if (row && row.blocked > 0) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`Timeout menunggu blokade lock PostgreSQL untuk ${applicationName}.`);
}

describe('Sale Correction & VOID Integration + Race Tests (Slice 14)', () => {
    let closeServerFn;
    let baseUrl;
    let dummyHash;
    const authConfig = loadAuthConfig();

    const createdUserIds = [];
    const createdCategoryIds = [];
    const createdProductIds = [];
    const createdSnackboxIds = [];
    const createdChannelIds = [];
    const createdPartnerIds = [];
    const createdBranchIds = [];
    const createdEventIds = [];
    const createdPeriodIds = [];
    const createdAssignmentIds = [];

    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceCategories = new Set();
    const unconfirmedRaceProducts = new Set();
    const unconfirmedRaceChannels = new Set();
    const unconfirmedRaceEvents = new Set();
    const unconfirmedRacePeriods = new Set();
    const unconfirmedRaceAssignments = new Set();

    before(async () => {
        dummyHash = await hashPassword('PasswordKuat123!');
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
    });

    async function cleanupFixtures() {
        const userIds = createdUserIds.filter((id) => !unconfirmedRaceUsers.has(id));
        const categoryIds = createdCategoryIds.filter((id) => !unconfirmedRaceCategories.has(id));
        const productIds = createdProductIds.filter((id) => !unconfirmedRaceProducts.has(id));
        const snackboxIds = createdSnackboxIds.slice();
        const channelIds = createdChannelIds.filter((id) => !unconfirmedRaceChannels.has(id));
        const partnerIds = createdPartnerIds.slice();
        const branchIds = createdBranchIds.slice();
        const eventIds = createdEventIds.filter((id) => !unconfirmedRaceEvents.has(id));
        const periodIds = createdPeriodIds.filter((id) => !unconfirmedRacePeriods.has(id));
        const assignmentIds = createdAssignmentIds.filter((id) => !unconfirmedRaceAssignments.has(id));

        if (userIds.length > 0) {
            const scopes = userIds.map((id) => `user:${id}`);
            await pool.query('DELETE FROM public.idempotency_records WHERE actor_scope = ANY($1::text[])', [
                scopes,
            ]);
            await pool.query('DELETE FROM public.audit_logs WHERE actor_id = ANY($1::uuid[])', [
                userIds,
            ]);
        }

        if (periodIds.length > 0 || channelIds.length > 0 || branchIds.length > 0 || userIds.length > 0) {
            await pool.query(
                `DELETE FROM public.stock_history sh
                 WHERE ($1::uuid[] <> '{}'::uuid[] AND sh.daily_stock_id IN (
                     SELECT id FROM public.event_daily_stocks WHERE period_id = ANY($1::uuid[])
                 ))
                 OR ($2::uuid[] <> '{}'::uuid[] AND sh.actor_id = ANY($2::uuid[]))`,
                [periodIds, userIds]
            );

            await pool.query(
                `DELETE FROM public.sale_item_components
                 WHERE sale_item_id IN (
                     SELECT si.id FROM public.sale_items si
                     JOIN public.sales s ON s.id = si.sale_id
                     WHERE ($1::uuid[] <> '{}'::uuid[] AND s.period_id = ANY($1::uuid[]))
                        OR ($2::uuid[] <> '{}'::uuid[] AND s.channel_id = ANY($2::uuid[]))
                        OR ($3::uuid[] <> '{}'::uuid[] AND s.branch_id = ANY($3::uuid[]))
                        OR ($4::uuid[] <> '{}'::uuid[] AND s.created_by = ANY($4::uuid[]))
                 )`,
                [periodIds, channelIds, branchIds, userIds]
            );

            await pool.query(
                `DELETE FROM public.sale_items
                 WHERE sale_id IN (
                     SELECT s.id FROM public.sales s
                     WHERE ($1::uuid[] <> '{}'::uuid[] AND s.period_id = ANY($1::uuid[]))
                        OR ($2::uuid[] <> '{}'::uuid[] AND s.channel_id = ANY($2::uuid[]))
                        OR ($3::uuid[] <> '{}'::uuid[] AND s.branch_id = ANY($3::uuid[]))
                        OR ($4::uuid[] <> '{}'::uuid[] AND s.created_by = ANY($4::uuid[]))
                 )`,
                [periodIds, channelIds, branchIds, userIds]
            );

            await pool.query(
                `DELETE FROM public.sales
                 WHERE ($1::uuid[] <> '{}'::uuid[] AND period_id = ANY($1::uuid[]))
                    OR ($2::uuid[] <> '{}'::uuid[] AND channel_id = ANY($2::uuid[]))
                    OR ($3::uuid[] <> '{}'::uuid[] AND branch_id = ANY($3::uuid[]))
                    OR ($4::uuid[] <> '{}'::uuid[] AND created_by = ANY($4::uuid[]))`,
                [periodIds, channelIds, branchIds, userIds]
            );
        }

        if (periodIds.length > 0) {
            await pool.query(
                `DELETE FROM public.stock_delivery_items
                 WHERE delivery_id IN (
                     SELECT id FROM public.stock_deliveries WHERE period_id = ANY($1::uuid[])
                 )`,
                [periodIds]
            );
            await pool.query('DELETE FROM public.stock_deliveries WHERE period_id = ANY($1::uuid[])', [
                periodIds,
            ]);
            await pool.query('DELETE FROM public.event_daily_stocks WHERE period_id = ANY($1::uuid[])', [
                periodIds,
            ]);
        }

        if (assignmentIds.length > 0) {
            await pool.query('DELETE FROM public.event_assignments WHERE id = ANY($1::uuid[])', [
                assignmentIds,
            ]);
        }
        if (periodIds.length > 0) {
            await pool.query('DELETE FROM public.event_periods WHERE id = ANY($1::uuid[])', [periodIds]);
        }
        if (eventIds.length > 0) {
            await pool.query('DELETE FROM public.events WHERE id = ANY($1::uuid[])', [eventIds]);
        }
        if (snackboxIds.length > 0) {
            await pool.query(
                `DELETE FROM public.snackbox_version_items
                 WHERE snackbox_version_id IN (
                     SELECT id FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])
                 )`,
                [snackboxIds]
            );
            await pool.query('DELETE FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])', [
                snackboxIds,
            ]);
            await pool.query('DELETE FROM public.snackbox_items WHERE snackbox_id = ANY($1::uuid[])', [
                snackboxIds,
            ]);
            await pool.query('DELETE FROM public.snackboxes WHERE id = ANY($1::uuid[])', [snackboxIds]);
        }
        if (productIds.length > 0) {
            await pool.query(
                'DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])',
                [productIds]
            );
            await pool.query('DELETE FROM public.products WHERE id = ANY($1::uuid[])', [productIds]);
        }
        if (categoryIds.length > 0) {
            await pool.query('DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])', [
                categoryIds,
            ]);
        }
        if (branchIds.length > 0) {
            await pool.query('DELETE FROM public.consignment_branches WHERE id = ANY($1::uuid[])', [
                branchIds,
            ]);
        }
        if (partnerIds.length > 0) {
            await pool.query('DELETE FROM public.consignment_partners WHERE id = ANY($1::uuid[])', [
                partnerIds,
            ]);
        }
        if (channelIds.length > 0) {
            await pool.query('DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])', [channelIds]);
        }
        if (userIds.length > 0) {
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [
                userIds,
            ]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [userIds]);
        }

        createdAssignmentIds.length = 0;
        createdPeriodIds.length = 0;
        createdEventIds.length = 0;
        createdSnackboxIds.length = 0;
        createdProductIds.length = 0;
        createdCategoryIds.length = 0;
        createdBranchIds.length = 0;
        createdPartnerIds.length = 0;
        createdChannelIds.length = 0;
        createdUserIds.length = 0;

        for (const id of unconfirmedRaceAssignments) createdAssignmentIds.push(id);
        for (const id of unconfirmedRacePeriods) createdPeriodIds.push(id);
        for (const id of unconfirmedRaceEvents) createdEventIds.push(id);
        for (const id of unconfirmedRaceChannels) createdChannelIds.push(id);
        for (const id of unconfirmedRaceProducts) createdProductIds.push(id);
        for (const id of unconfirmedRaceCategories) createdCategoryIds.push(id);
        for (const [id] of unconfirmedRaceUsers) createdUserIds.push(id);
    }

    afterEach(async () => {
        await cleanupFixtures();
    });

    after(async () => {
        if (closeServerFn) {
            await closeServerFn();
        }
    });

    async function getServerDates() {
        const { rows: [row] } = await pool.query(
            `SELECT
                to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date - 1), 'YYYY-MM-DD') AS yesterday,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date - 2), 'YYYY-MM-DD') AS two_days_ago,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date + 1), 'YYYY-MM-DD') AS tomorrow,
                (((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date + time '00:00:00') AT TIME ZONE 'Asia/Jakarta') AS wib_midnight,
                (((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date + 1 + time '00:00:00') AT TIME ZONE 'Asia/Jakarta') AS next_wib_midnight`
        );

        const yesterday08Wib = `${row.yesterday}T08:00:00+07:00`;
        const yesterday18Wib = `${row.yesterday}T18:00:00+07:00`;
        const twoDaysAgo08Wib = `${row.two_days_ago}T08:00:00+07:00`;
        const twoDaysAgo18Wib = `${row.two_days_ago}T18:00:00+07:00`;

        return {
            today: row.today,
            yesterday: row.yesterday,
            two_days_ago: row.two_days_ago,
            tomorrow: row.tomorrow,
            wib_midnight_iso: row.wib_midnight.toISOString(),
            next_wib_midnight_iso: row.next_wib_midnight.toISOString(),
            yesterday_08_wib: yesterday08Wib,
            yesterday_18_wib: yesterday18Wib,
            two_days_ago_08_wib: twoDaysAgo08Wib,
            two_days_ago_18_wib: twoDaysAgo18Wib,
        };
    }

    async function createTestUser({ usernamePrefix, role = 'SUPERADMIN', isActive = true } = {}) {
        const suffix = randomUUID().slice(0, 8);
        const username = `${usernamePrefix}_${suffix}`;
        const email = `${TEST_PREFIX}_${username}@example.test`;
        const phone = `0812${Math.floor(10000000 + Math.random() * 89999999)}`;

        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (username, email, password, role, full_name, phone_number, address, is_active, must_change_password)
             VALUES ($1, $2, $3, $4, $5, $6, 'Jl. Melati No. 5', $7, false)
             RETURNING id, username, role, is_active`,
            [username, email, dummyHash, role, `Test ${username}`, phone, isActive]
        );
        createdUserIds.push(user.id);
        return user;
    }

    async function createSessionForUser(userId) {
        const rawToken = generateToken();
        const hashed = hashToken(rawToken);
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '2 hours')
             RETURNING id`,
            [userId, hashed]
        );
        return {
            sessionId: session.id,
            cookieHeader: `${authConfig.sessionCookieName}=${rawToken}`,
        };
    }

    async function apiJson(cookieHeader, method, path, body, extraHeaders = {}) {
        const res = await fetch(`${baseUrl}${path}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                ...(cookieHeader ? { Cookie: cookieHeader } : {}),
                ...extraHeaders,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const json = await res.json();
        return { status: res.status, headers: res.headers, json };
    }

    async function createCategoryViaApi(cookieHeader, name) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/product-categories', {
            name: `${name} ${randomUUID().slice(0, 6)}`,
        });
        assert.equal(res.status, 201);
        createdCategoryIds.push(res.json.data.category.id);
        return res.json.data.category.id;
    }

    async function createProductViaApi(
        cookieHeader,
        categoryId,
        { name, retailPrice, hpp, canSellIndividually = true }
    ) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/products', {
            product_category_id: categoryId,
            name: `${name} ${randomUUID().slice(0, 6)}`,
            retail_price: retailPrice,
            hpp,
            can_sell_individually: canSellIndividually,
            is_active: true,
        });
        assert.equal(res.status, 201);
        createdProductIds.push(res.json.data.product.id);
        return res.json.data.product;
    }

    async function createSnackboxViaApi(cookieHeader, { name, packagingCost, items }) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/snackboxes', {
            name: `${name} ${randomUUID().slice(0, 6)}`,
            packaging_cost: packagingCost,
            is_active: true,
            items,
        });
        assert.equal(res.status, 201);
        createdSnackboxIds.push(res.json.data.snackbox.id);
        return res.json.data.snackbox;
    }

    async function createChannelViaApi(cookieHeader, name, channelKind) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/sales-channels', {
            name: `${name} ${randomUUID().slice(0, 6)}`,
            channel_kind: channelKind,
            is_active: true,
        });
        assert.equal(res.status, 201);
        createdChannelIds.push(res.json.data.sales_channel.id);
        return res.json.data.sales_channel;
    }

    async function createPartnerViaApi(cookieHeader, name) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/consignment-partners', {
            name: `${name} ${randomUUID().slice(0, 6)}`,
            is_active: true,
        });
        assert.equal(res.status, 201);
        createdPartnerIds.push(res.json.data.partner.id);
        return res.json.data.partner;
    }

    async function createBranchViaApi(cookieHeader, partnerId, name) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/consignment-branches', {
            partner_id: partnerId,
            name: `${name} ${randomUUID().slice(0, 6)}`,
            branch_code: `BR-${randomUUID().slice(0, 6).toUpperCase()}`,
            is_active: true,
        });
        assert.equal(res.status, 201);
        createdBranchIds.push(res.json.data.branch.id);
        return res.json.data.branch;
    }

    async function createEventViaApi(cookieHeader, name, isActive = true) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/events', {
            name: `${name} ${randomUUID().slice(0, 6)}`,
            is_active: isActive,
        });
        assert.equal(res.status, 201);
        createdEventIds.push(res.json.data.event.id);
        return res.json.data.event;
    }

    async function createPeriodViaApi(cookieHeader, { eventId, location, startsAt, endsAt }) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/event-periods', {
            event_id: eventId,
            location,
            starts_at: startsAt,
            ends_at: endsAt,
        });
        assert.equal(res.status, 201);
        createdPeriodIds.push(res.json.data.period.id);
        return res.json.data.period;
    }

    async function createAssignmentViaApi(cookieHeader, { periodId, spgUserId, startsAt, endsAt }) {
        const res = await apiJson(cookieHeader, 'POST', '/api/v1/event-assignments', {
            period_id: periodId,
            user_id: spgUserId,
            starts_at: startsAt,
            ends_at: endsAt,
        });
        assert.equal(res.status, 201);
        createdAssignmentIds.push(res.json.data.assignment.id);
        return res.json.data.assignment;
    }

    async function dispatchAndConfirmStock(
        cookieHeader,
        { periodId, stockDate, productId, qty, isHistorical = false, receivedAt }
    ) {
        const dispatchRes = await apiJson(
            cookieHeader,
            'POST',
            '/api/v1/stock-deliveries',
            {
                period_id: periodId,
                target_date: stockDate,
                items: [{ product_id: productId, quantity: qty }],
            },
            { 'Idempotency-Key': `disp-${randomUUID()}` }
        );
        assert.equal(dispatchRes.status, 201);

        const item = dispatchRes.json.data.delivery.items[0];
        const confirmPayload = { version: item.version };
        if (isHistorical) {
            confirmPayload.confirmation_reason = 'Konfirmasi stok historis tes';
            if (receivedAt !== undefined) {
                confirmPayload.received_at = receivedAt;
            }
        }
        const confirmRes = await apiJson(
            cookieHeader,
            'POST',
            `/api/v1/stock-delivery-items/${item.id}/confirm`,
            confirmPayload
        );
        assert.equal(confirmRes.status, 200);
        return confirmRes.json.data.item;
    }

    it('1. Auth & RBAC: menolak unauthenticated (401), ADMIN/SPG pre-validasi (403) sebelum Joi 400, dan Origin salah (403)', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner_rbac', role: 'SUPERADMIN' });
        const admin = await createTestUser({ usernamePrefix: 'admin_rbac', role: 'ADMIN' });
        const spg = await createTestUser({ usernamePrefix: 'spg_rbac', role: 'SPG' });

        const ownerSession = await createSessionForUser(owner.id);
        const adminSession = await createSessionForUser(admin.id);
        const spgSession = await createSessionForUser(spg.id);
        const dummyId = randomUUID();

        // 401
        const unauthPatch = await apiJson(null, 'PATCH', `/api/v1/sales/${dummyId}`, {});
        assert.equal(unauthPatch.status, 401);
        const unauthVoid = await apiJson(null, 'POST', `/api/v1/sales/${dummyId}/void`, {});
        assert.equal(unauthVoid.status, 401);

        // 403 pre-validation for ADMIN and SPG even with invalid UUID & malformed body
        for (const sess of [adminSession, spgSession]) {
            const p = await apiJson(sess.cookieHeader, 'PATCH', '/api/v1/sales/not-a-uuid', {
                bad: 1,
            });
            assert.equal(p.status, 403);
            const v = await apiJson(sess.cookieHeader, 'POST', '/api/v1/sales/not-a-uuid/void', {
                bad: 1,
            });
            assert.equal(v.status, 403);
        }

        // Bad origin 403
        const badOrigin = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            `/api/v1/sales/${dummyId}/void`,
            { version: 1, void_reason: 'Batal' },
            { Origin: 'https://evil.example.com' }
        );
        assert.equal(badOrigin.status, 403);

        // Not found 404
        const notFoundPatch = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${dummyId}`,
            { version: 1, reason: 'Cek 404', payment_method: 'QRIS' }
        );
        assert.equal(notFoundPatch.status, 404);

        const notFoundVoid = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            `/api/v1/sales/${dummyId}/void`,
            { version: 1, void_reason: 'Cek 404' }
        );
        assert.equal(notFoundVoid.status, 404);
    });

    it('2. POST /sales/:id/void: mem-VOID penjualan POS & manual, mengembalikan stok event 1x, audit bebas PII, mengecualikan dari summary, dan menolak double-VOID / stale version', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner_void', role: 'SUPERADMIN' });
        const spg = await createTestUser({ usernamePrefix: 'spg_void', role: 'SPG' });
        const ownerSession = await createSessionForUser(owner.id);
        const spgSession = await createSessionForUser(spg.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Roti Void');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Roti Sosis',
            retailPrice: '15000.00',
            hpp: '7000.00',
        });
        const sb = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Paket Void',
            packagingCost: '1500.00',
            items: [{ product_id: prodA.id, quantity: 2 }],
        });

        const eventChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Booth Event', 'EVENT');
        const onlineChannel = await createChannelViaApi(ownerSession.cookieHeader, 'WA Online', 'ONLINE');

        const ev = await createEventViaApi(ownerSession.cookieHeader, 'Event Void Test', true);
        const period = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: ev.id,
            location: 'Lobby',
            startsAt: dates.wib_midnight_iso,
            endsAt: dates.next_wib_midnight_iso,
        });
        await createAssignmentViaApi(ownerSession.cookieHeader, {
            periodId: period.id,
            spgUserId: spg.id,
            startsAt: dates.wib_midnight_iso,
            endsAt: dates.next_wib_midnight_iso,
        });

        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: period.id,
            stockDate: dates.today,
            productId: prodA.id,
            qty: 10,
        });

        // Create POS sale (qty 3 -> remaining stock 7)
        const posCreate = await apiJson(
            spgSession.cookieHeader,
            'POST',
            '/api/v1/sales/pos',
            {
                channel_id: eventChannel.id,
                payment_method: 'TUNAI',
                customer_name: 'Ibu Rahasia',
                customer_whatsapp: '+6281111222333',
                items: [{ product_id: prodA.id, quantity: 3 }],
            },
            { 'Idempotency-Key': `pos-void-${randomUUID()}` }
        );
        assert.equal(posCreate.status, 201);
        const posSale = posCreate.json.data.sale;

        // Create Manual snackbox sale
        const manualCreate = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ snackbox_id: sb.id, quantity: 2, unit_price: '40000.00' }],
            },
            { 'Idempotency-Key': `man-void-${randomUUID()}` }
        );
        assert.equal(manualCreate.status, 201);
        const manualSale = manualCreate.json.data.sale;

        // Validation guards: blank reason -> 400, stale version -> 409
        const blankVoid = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            `/api/v1/sales/${posSale.id}/void`,
            { version: 1, void_reason: '   ' }
        );
        assert.equal(blankVoid.status, 400);

        const staleVoid = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            `/api/v1/sales/${posSale.id}/void`,
            { version: 99, void_reason: 'Stale version' }
        );
        assert.equal(staleVoid.status, 409);

        // Void POS sale
        const voidPosRes = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            `/api/v1/sales/${posSale.id}/void`,
            { version: posSale.version, void_reason: 'Salah input item oleh SPG' }
        );
        assert.equal(voidPosRes.status, 200);
        const voidedPos = voidPosRes.json.data.sale;
        assert.equal(voidedPos.status, 'VOID');
        assert.equal(voidedPos.version, 2);
        assert.equal(voidedPos.voided_by, owner.id);
        assert.equal(voidedPos.voided_by_username, owner.username);
        assert.ok(voidedPos.voided_at);
        assert.equal(voidedPos.void_reason, 'Salah input item oleh SPG');
        assert.equal(voidedPos.total_amount, '45000.00');
        assert.equal(voidedPos.total_hpp, '21000.00');

        // Stock restored 7 -> 10
        const { rows: [stockRow] } = await pool.query(
            `SELECT real_time_stock, version FROM public.event_daily_stocks
             WHERE period_id = $1 AND stock_date = $2::date AND product_id = $3`,
            [period.id, dates.today, prodA.id]
        );
        assert.equal(Number(stockRow.real_time_stock), 10);

        const { rows: voidHistRows } = await pool.query(
            `SELECT action, available_before, available_after, reason, operation_key
             FROM public.stock_history
             WHERE sale_id = $1 AND action = 'SALE_VOID'`,
            [posSale.id]
        );
        assert.equal(voidHistRows.length, 1);
        assert.equal(Number(voidHistRows[0].available_before), 7);
        assert.equal(Number(voidHistRows[0].available_after), 10);
        assert.equal(voidHistRows[0].reason, 'Salah input item oleh SPG');
        assert.equal(voidHistRows[0].operation_key, `SALE_VOID:${posSale.id}`);

        // Double-VOID rejected with 409 (both v1 and v2)
        for (const ver of [1, 2]) {
            const dupVoid = await apiJson(
                ownerSession.cookieHeader,
                'POST',
                `/api/v1/sales/${posSale.id}/void`,
                { version: ver, void_reason: 'VOID ulang' }
            );
            assert.equal(dupVoid.status, 409);
            assert.match(dupVoid.json.message, /sudah berstatus VOID/i);
        }

        // PII-free audit_logs verification
        const { rows: [auditRow] } = await pool.query(
            `SELECT action, entity_id, reason, before_data, after_data
             FROM public.audit_logs
             WHERE entity_id = $1 AND action = 'SALE_VOID'`,
            [posSale.id]
        );
        assert.ok(auditRow);
        assert.equal(auditRow.reason, 'Salah input item oleh SPG');
        assert.equal(auditRow.before_data.has_customer_name, true);
        assert.equal(auditRow.before_data.has_customer_whatsapp, true);
        assert.equal(JSON.stringify(auditRow).includes('Ibu Rahasia'), false);
        assert.equal(JSON.stringify(auditRow).includes('081111222333'), false);

        // Verify summary exclusion on both GET /sales (channel-scoped) and GET /sales/pos/my-history
        const ownerList = await apiJson(
            ownerSession.cookieHeader,
            'GET',
            `/api/v1/sales?channel_id=${eventChannel.id}`
        );
        assert.equal(ownerList.status, 200);
        assert.equal(ownerList.json.data.summary.total_transactions, 1);
        assert.equal(ownerList.json.data.summary.posted_transactions, 0);
        assert.equal(ownerList.json.data.summary.void_transactions, 1);
        assert.equal(ownerList.json.data.summary.total_revenue, '0.00');
        assert.equal(ownerList.json.data.summary.total_hpp, '0.00');

        const spgHist = await apiJson(spgSession.cookieHeader, 'GET', '/api/v1/sales/pos/my-history');
        assert.equal(spgHist.status, 200);
        assert.equal(spgHist.json.data.summary.total_transactions, 1);
        assert.equal(spgHist.json.data.summary.posted_transactions, 0);
        assert.equal(spgHist.json.data.summary.total_revenue, '0.00');

        // Void manual snackbox sale (0 stock_history rows)
        const voidManualRes = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            `/api/v1/sales/${manualSale.id}/void`,
            { version: manualSale.version, void_reason: 'Pesanan dibatalkan pembeli' }
        );
        assert.equal(voidManualRes.status, 200);
        assert.equal(voidManualRes.json.data.sale.status, 'VOID');

        const { rows: manualHistRows } = await pool.query(
            `SELECT count(*)::int AS cnt FROM public.stock_history WHERE sale_id = $1`,
            [manualSale.id]
        );
        assert.equal(manualHistRows[0].cnt, 0);
    });

    it('3. PATCH /sales/:id: menjaga item.id & snapshot lama saat koreksi qty POS, merekonsiliasi stok, menolak timing POS/VOID/stok kurang, dan mendukung koreksi snackbox & branch konsinyasi', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner_patch', role: 'SUPERADMIN' });
        const spg = await createTestUser({ usernamePrefix: 'spg_patch', role: 'SPG' });
        const ownerSession = await createSessionForUser(owner.id);
        const spgSession = await createSessionForUser(spg.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Roti Patch');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Coklat',
            retailPrice: '10000.00',
            hpp: '4000.00',
        });
        const prodB = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Keju',
            retailPrice: '12000.00',
            hpp: '5000.00',
        });
        const compHidden = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Kue Mini',
            retailPrice: '3000.00',
            hpp: '1500.00',
            canSellIndividually: false,
        });
        const sb = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Snackbox Kor',
            packagingCost: '2000.00',
            items: [{ product_id: prodA.id, quantity: 2 }],
        });

        const eventChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Event Kor', 'EVENT');
        const onlineChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Online Kor', 'ONLINE');
        const consignChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Consign Kor', 'CONSIGNMENT');
        const partner = await createPartnerViaApi(ownerSession.cookieHeader, 'Partner Kor');
        const branch1 = await createBranchViaApi(ownerSession.cookieHeader, partner.id, 'Cabang 1');
        const branch2 = await createBranchViaApi(ownerSession.cookieHeader, partner.id, 'Cabang 2');
        const inactiveBranch = await createBranchViaApi(ownerSession.cookieHeader, partner.id, 'Cabang Nonaktif');

        const deactivateBranchRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/consignment-branches/${inactiveBranch.id}`,
            { version: inactiveBranch.version, is_active: false }
        );
        assert.equal(deactivateBranchRes.status, 200);

        const ev = await createEventViaApi(ownerSession.cookieHeader, 'Event Kor', true);
        const period = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: ev.id,
            location: 'Atrium',
            startsAt: dates.wib_midnight_iso,
            endsAt: dates.next_wib_midnight_iso,
        });
        await createAssignmentViaApi(ownerSession.cookieHeader, {
            periodId: period.id,
            spgUserId: spg.id,
            startsAt: dates.wib_midnight_iso,
            endsAt: dates.next_wib_midnight_iso,
        });

        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: period.id,
            stockDate: dates.today,
            productId: prodA.id,
            qty: 10,
        });

        // A) POS sale qty=2 (remaining stock = 8)
        const posCreate = await apiJson(
            spgSession.cookieHeader,
            'POST',
            '/api/v1/sales/pos',
            {
                channel_id: eventChannel.id,
                payment_method: 'TUNAI',
                customer_name: 'Pelanggan Lama',
                customer_whatsapp: '+6281234567890',
                items: [{ product_id: prodA.id, quantity: 2 }],
            },
            { 'Idempotency-Key': `pos-patch-${randomUUID()}` }
        );
        assert.equal(posCreate.status, 201);
        const posId = posCreate.json.data.sale.id;
        const posOwnerBefore = (
            await apiJson(ownerSession.cookieHeader, 'GET', `/api/v1/sales/${posId}`)
        ).json.data.sale;
        const origPosItemId = posOwnerBefore.items[0].id;
        const origPriceHistoryId = posOwnerBefore.items[0].product_price_history_id;

        // Raise price AND deactivate prodA in master
        const priceHikeRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/products/${prodA.id}`,
            {
                version: prodA.version,
                retail_price: '25000.00',
                hpp: '15000.00',
                is_active: false,
            }
        );
        assert.equal(priceHikeRes.status, 200);

        // Increase qty 2 -> 5 via PATCH -> preserves ID & old price/HPP snapshot! Stock 8 -> 5
        const posIncRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${posId}`,
            {
                version: 1,
                reason: 'Tambah qty POS sesuai struk',
                payment_method: 'QRIS',
                customer_name: '   ',
                items: [{ id: origPosItemId, product_id: prodA.id, quantity: 5 }],
            }
        );
        assert.equal(posIncRes.status, 200);
        const posInc = posIncRes.json.data.sale;
        assert.equal(posInc.version, 2);
        assert.equal(posInc.payment_method, 'QRIS');
        assert.equal(posInc.customer_name, null);
        assert.equal(posInc.items[0].id, origPosItemId);
        assert.equal(posInc.items[0].quantity, 5);
        assert.equal(posInc.items[0].unit_price, '10000.00');
        assert.equal(posInc.items[0].unit_hpp, '4000.00');
        assert.equal(posInc.items[0].product_price_history_id, origPriceHistoryId);
        assert.equal(posInc.total_amount, '50000.00');
        assert.equal(posInc.total_hpp, '20000.00');

        // Decrease qty 5 -> 3 (stock 5 -> 7)
        const posDecRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${posId}`,
            {
                version: 2,
                reason: 'Kurangi qty POS',
                items: [{ product_id: prodA.id, quantity: 3 }],
            }
        );
        assert.equal(posDecRes.status, 200);
        assert.equal(posDecRes.json.data.sale.items[0].id, origPosItemId);
        assert.equal(posDecRes.json.data.sale.items[0].unit_price, '10000.00');

        const { rows: [stockAfterDec] } = await pool.query(
            `SELECT real_time_stock FROM public.event_daily_stocks
             WHERE period_id = $1 AND stock_date = $2::date AND product_id = $3`,
            [period.id, dates.today, prodA.id]
        );
        assert.equal(Number(stockAfterDec.real_time_stock), 7);

        // Insufficient stock (qty = 99) -> 409 & zero side effect
        const overStockRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${posId}`,
            {
                version: 3,
                reason: 'Melebihi stok',
                items: [{ product_id: prodA.id, quantity: 99 }],
            }
        );
        assert.equal(overStockRes.status, 409);

        // Reject POS date change (400)
        const posDateChange = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${posId}`,
            {
                version: 3,
                reason: 'Ubah tanggal POS',
                transaction_date: dates.yesterday,
            }
        );
        assert.equal(posDateChange.status, 400);

        // B) Reactivate prodA cleanly & verify manual snackbox corrections (preserve, override, add/remove item)
        const reactivateA = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/products/${prodA.id}`,
            { version: priceHikeRes.json.data.product.version, is_active: true }
        );
        assert.equal(reactivateA.status, 200);

        const sbSaleCreate = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ snackbox_id: sb.id, quantity: 1, unit_price: '45000.00' }],
            },
            { 'Idempotency-Key': `sb-patch-${randomUUID()}` }
        );
        assert.equal(sbSaleCreate.status, 201);
        const sbSale = sbSaleCreate.json.data.sale;
        const origSbItemId = sbSale.items[0].id;
        const origSbHpp = sbSale.items[0].unit_hpp;
        const origSbVersionId = sbSale.items[0].snackbox_version_id;

        // Change master snackbox composition & packaging_cost -> existing qty-only PATCH must PRESERVE snapshot!
        const sbMasterPatch = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/snackboxes/${sb.id}`,
            {
                version: sb.version,
                packaging_cost: '5000.00',
                items: [{ product_id: prodB.id, quantity: 4 }],
            }
        );
        assert.equal(sbMasterPatch.status, 200);

        const sbQtyOnlyRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${sbSale.id}`,
            {
                version: 1,
                reason: 'Tambah jumlah snackbox',
                items: [{ id: origSbItemId, snackbox_id: sb.id, quantity: 3 }],
            }
        );
        assert.equal(sbQtyOnlyRes.status, 200);
        const sbQtyOnly = sbQtyOnlyRes.json.data.sale;
        assert.equal(sbQtyOnly.items[0].id, origSbItemId);
        assert.equal(sbQtyOnly.items[0].unit_hpp, origSbHpp);
        assert.equal(sbQtyOnly.items[0].snackbox_version_id, origSbVersionId);
        assert.equal(sbQtyOnly.total_amount, '135000.00');

        // Explicit OWNER_OVERRIDE components including non-individual product (can_sell_individually: false)
        const sbOverrideRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${sbSale.id}`,
            {
                version: 2,
                reason: 'Sesuaikan komposisi aktual snackbox',
                items: [
                    {
                        id: origSbItemId,
                        snackbox_id: sb.id,
                        quantity: 2,
                        unit_price: '30000.00',
                        components: [
                            { product_id: prodB.id, quantity_per_package: 1 },
                            { product_id: compHidden.id, quantity_per_package: 2 },
                        ],
                    },
                ],
            }
        );
        assert.equal(sbOverrideRes.status, 200);
        const sbOverridden = sbOverrideRes.json.data.sale;
        assert.equal(sbOverridden.items[0].composition_basis, 'OWNER_OVERRIDE');
        assert.equal(sbOverridden.items[0].components.length, 2);

        // Date change (yesterday -> today) re-resolves new snackbox version (today's update!) & drops override when items updated without override, OR remove snackbox & add prodB (testing ON DELETE RESTRICT cleanup)
        const sbReplaceRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${sbSale.id}`,
            {
                version: 3,
                reason: 'Ganti snackbox menjadi produk satuan di hari ini',
                transaction_date: dates.today,
                items: [{ product_id: prodB.id, quantity: 4, unit_price: '12000.00' }],
            }
        );
        assert.equal(sbReplaceRes.status, 200);
        assert.equal(sbReplaceRes.json.data.sale.items[0].item_type, 'PRODUCT');
        assert.equal(sbReplaceRes.json.data.sale.items[0].product_id, prodB.id);

        // Void sbSale then verify PATCH returns 409
        const voidSb = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            `/api/v1/sales/${sbSale.id}/void`,
            { version: 4, void_reason: 'Tes tolak edit VOID' }
        );
        assert.equal(voidSb.status, 200);
        const editAfterVoid = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${sbSale.id}`,
            { version: 5, reason: 'Coba ubah pasca VOID', payment_method: 'QRIS' }
        );
        assert.equal(editAfterVoid.status, 409);

        // C) Consignment branch_id correction + PII-free audit check
        const consignCreate = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: consignChannel.id,
                branch_id: branch1.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ product_id: prodB.id, quantity: 2, unit_price: '11000.00' }],
            },
            { 'Idempotency-Key': `consign-patch-${randomUUID()}` }
        );
        assert.equal(consignCreate.status, 201);
        const consignSale = consignCreate.json.data.sale;

        const badBranchNull = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${consignSale.id}`,
            { version: 1, reason: 'Kosongkan cabang', branch_id: null }
        );
        assert.equal(badBranchNull.status, 400);

        const badBranchInactive = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${consignSale.id}`,
            { version: 1, reason: 'Cabang nonaktif', branch_id: inactiveBranch.id }
        );
        assert.equal(badBranchInactive.status, 400);

        const goodBranchPatch = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${consignSale.id}`,
            { version: 1, reason: 'Pindah cabang invoice', branch_id: branch2.id }
        );
        assert.equal(goodBranchPatch.status, 200);
        assert.equal(goodBranchPatch.json.data.sale.branch_id, branch2.id);

        const { rows: [corrAudit] } = await pool.query(
            `SELECT action, reason, before_data, after_data
             FROM public.audit_logs
             WHERE entity_id = $1 AND action = 'SALE_CORRECT'
             ORDER BY created_at ASC LIMIT 1`,
            [posId]
        );
        assert.ok(corrAudit);
        assert.equal(corrAudit.reason, 'Tambah qty POS sesuai struk');
        assert.equal(JSON.stringify(corrAudit).includes('Pelanggan Lama'), false);
        assert.equal(JSON.stringify(corrAudit).includes('081234567890'), false);
    });

    it('4. PATCH /sales/:id backfill lintas hari (two_days_ago -> yesterday): re-lookup harga hari tujuan & rekonsiliasi stok kedua hari', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner_bf_move', role: 'SUPERADMIN' });
        const ownerSession = await createSessionForUser(owner.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Roti BF Move');
        const prod = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Roti Move',
            retailPrice: '12000.00',
            hpp: '6000.00',
        });

        // Create Day 1 price history (two_days_ago) and Day 2 price history (yesterday)
        const { rows: [phDay1] } = await pool.query(
            `INSERT INTO public.product_price_histories (product_id, retail_price, hpp, effective_at, changed_by)
             VALUES ($1, 12000.00, 6000.00, $2::timestamptz, $3)
             RETURNING id`,
            [prod.id, dates.two_days_ago_08_wib, owner.id]
        );
        const { rows: [phDay2] } = await pool.query(
            `INSERT INTO public.product_price_histories (product_id, retail_price, hpp, effective_at, changed_by)
             VALUES ($1, 18000.00, 9000.00, $2::timestamptz, $3)
             RETURNING id`,
            [prod.id, dates.yesterday_08_wib, owner.id]
        );

        const eventChannel = await createChannelViaApi(ownerSession.cookieHeader, 'BF Event Ch', 'EVENT');
        const ev = await createEventViaApi(ownerSession.cookieHeader, 'Event Multi Hari', true);
        const period = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: ev.id,
            location: 'Hall A',
            startsAt: dates.two_days_ago_08_wib,
            endsAt: dates.yesterday_18_wib,
        });

        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: period.id,
            stockDate: dates.two_days_ago,
            productId: prod.id,
            qty: 10,
            isHistorical: true,
            receivedAt: dates.two_days_ago_08_wib,
        });
        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: period.id,
            stockDate: dates.yesterday,
            productId: prod.id,
            qty: 8,
            isHistorical: true,
            receivedAt: dates.yesterday_08_wib,
        });

        const bfCreate = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Input nota hari pertama',
                channel_id: eventChannel.id,
                period_id: period.id,
                transaction_date: dates.two_days_ago,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: prod.id, quantity: 3 }],
            },
            { 'Idempotency-Key': `bf-move-${randomUUID()}` }
        );
        assert.equal(bfCreate.status, 201);
        const sale = bfCreate.json.data.sale;
        assert.equal(sale.items[0].product_price_history_id, phDay1.id);
        assert.equal(sale.total_amount, '36000.00');

        // Move date from two_days_ago -> yesterday
        const moveRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${sale.id}`,
            {
                version: 1,
                reason: 'Nota ternyata untuk hari kedua',
                transaction_date: dates.yesterday,
            }
        );
        assert.equal(moveRes.status, 200);
        const moved = moveRes.json.data.sale;
        assert.equal(moved.transaction_date, dates.yesterday);
        assert.equal(moved.version, 2);
        assert.equal(moved.items[0].id, sale.items[0].id);
        assert.equal(moved.items[0].product_price_history_id, phDay2.id);
        assert.equal(moved.items[0].unit_price, '18000.00');
        assert.equal(moved.items[0].unit_hpp, '9000.00');
        assert.equal(moved.total_amount, '54000.00');

        // Check both days' stocks
        const { rows: stockRows } = await pool.query(
            `SELECT to_char(stock_date, 'YYYY-MM-DD') AS stock_date, real_time_stock
             FROM public.event_daily_stocks
             WHERE period_id = $1 AND product_id = $2
             ORDER BY stock_date ASC`,
            [period.id, prod.id]
        );
        assert.equal(Number(stockRows[0].real_time_stock), 10); // Day 1 restored 7 -> 10
        assert.equal(Number(stockRows[1].real_time_stock), 5);  // Day 2 deducted 8 -> 5

        const { rows: corrHist } = await pool.query(
            `SELECT action, available_before, available_after, operation_key
             FROM public.stock_history
             WHERE sale_id = $1 AND action = 'SALE_CORRECTION'
             ORDER BY available_after DESC`,
            [sale.id]
        );
        assert.equal(corrHist.length, 2);
        assert.equal(corrHist[0].operation_key, `SALE_CORRECTION:${sale.id}:v2`);
        assert.equal(corrHist[1].operation_key, `SALE_CORRECTION:${sale.id}:v2`);
    });

    it('5. Real PG Race Tests (pg_blocking_pids): Double VOID paralel, Two-Way VOID vs PATCH, & Two-Way Move Backfill vs Shrink Period', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner_r14', role: 'SUPERADMIN' });
        const spg = await createTestUser({ usernamePrefix: 'spg_r14', role: 'SPG' });
        const ownerSession = await createSessionForUser(owner.id);
        const spgSession = await createSessionForUser(spg.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Race14 Cat');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Roti Race14',
            retailPrice: '10000.00',
            hpp: '5000.00',
        });
        const eventChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Race14 Event', 'EVENT');
        const ev = await createEventViaApi(ownerSession.cookieHeader, 'Race14 Expo', true);

        const activePeriod = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: ev.id,
            location: 'POS Race Hall',
            startsAt: dates.wib_midnight_iso,
            endsAt: dates.next_wib_midnight_iso,
        });
        await createAssignmentViaApi(ownerSession.cookieHeader, {
            periodId: activePeriod.id,
            spgUserId: spg.id,
            startsAt: dates.wib_midnight_iso,
            endsAt: dates.next_wib_midnight_iso,
        });
        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: activePeriod.id,
            stockDate: dates.today,
            productId: prodA.id,
            qty: 20,
        });

        async function createPosSaleQty(qty) {
            const res = await apiJson(
                spgSession.cookieHeader,
                'POST',
                '/api/v1/sales/pos',
                {
                    channel_id: eventChannel.id,
                    payment_method: 'TUNAI',
                    items: [{ product_id: prodA.id, quantity: qty }],
                },
                { 'Idempotency-Key': `r14-pos-${randomUUID()}` }
            );
            assert.equal(res.status, 201);
            return res.json.data.sale;
        }

        async function runTwoWayRace({ label, triggerMatcher, runPair, assertPair }) {
            const raceAppName = `ak_s14_race_${randomUUID().slice(0, 8)}`;
            const racePool = createRacePool(raceAppName);
            const firstHeld = createDeferred();
            const releaseFirst = createDeferred();
            let triggerConsumed = false;
            let raceServer;
            const abortController = new AbortController();
            const requests = [];

            const raceDb = {
                query: (...args) => racePool.query(...args),
                pool: {
                    connect: async () => {
                        const rawClient = await racePool.connect();
                        return {
                            query: async (sql, params) => {
                                const res = await rawClient.query(sql, params);
                                if (
                                    !triggerConsumed &&
                                    typeof sql === 'string' &&
                                    triggerMatcher(sql)
                                ) {
                                    triggerConsumed = true;
                                    firstHeld.resolve();
                                    await waitWithTimeout(
                                        releaseFirst.promise,
                                        4000,
                                        `${label}: releaseFirst`
                                    );
                                }
                                return res;
                            },
                            release: (err) => rawClient.release(err),
                        };
                    },
                },
            };

            const raceApp = app.createApp({ db: raceDb });
            await raceApp.init();
            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
            const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

            try {
                const pair = await runPair({
                    raceBaseUrl,
                    abortController,
                    requests,
                    firstHeld,
                    releaseFirst,
                    raceAppName,
                });
                await assertPair(...pair);
            } catch (err) {
                err.message = `[${label}] ${err.message}`;
                throw err;
            } finally {
                releaseFirst.resolve();
                await Promise.allSettled(requests);
                await closeServer(raceServer);

                let dbConfirmed = false;
                const endPromise = racePool.end();
                endPromise.catch(() => {});
                try {
                    await waitWithTimeout(endPromise, 3000, `${label}: racePool.end()`);
                    dbConfirmed = true;
                } catch {
                    abortController.abort();
                    await confirmTerminateRaceBackends(raceAppName);
                    await waitWithTimeout(
                        endPromise,
                        3000,
                        `${label}: racePool.end() setelah terminasi`
                    );
                    dbConfirmed = true;
                } finally {
                    if (!dbConfirmed) {
                        unconfirmedRaceUsers.set(owner.id, owner);
                        unconfirmedRaceUsers.set(spg.id, spg);
                        unconfirmedRaceCategories.add(catId);
                        unconfirmedRaceProducts.add(prodA.id);
                        unconfirmedRaceChannels.add(eventChannel.id);
                        for (const evId of createdEventIds) unconfirmedRaceEvents.add(evId);
                        for (const pId of createdPeriodIds) unconfirmedRacePeriods.add(pId);
                        for (const aId of createdAssignmentIds) unconfirmedRaceAssignments.add(aId);
                    }
                }
            }
        }

        // Race 1 (mandatory): 2 parallel POST /sales/:id/void -> [200, 409], stock restored 1x, 1 SALE_VOID row
        const saleForDoubleVoid = await createPosSaleQty(4); // stock 20 -> 16
        await runTwoWayRace({
            label: 'Race 1 (Double VOID paralel)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.sales') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const body = JSON.stringify({ version: 1, void_reason: 'Race double VOID' });
                const makeReq = () =>
                    fetch(`${raceBaseUrl}/api/v1/sales/${saleForDoubleVoid.id}/void`, {
                        method: 'POST',
                        signal: raceSignal(abortController, 5000),
                        headers: {
                            'Content-Type': 'application/json',
                            Origin: ORIGIN,
                            Cookie: ownerSession.cookieHeader,
                        },
                        body,
                    });

                const req1 = makeReq();
                requests.push(req1);
                await waitWithTimeout(firstHeld.promise, 4000, 'req1 FOR UPDATE sales');

                const req2 = makeReq();
                requests.push(req2);
                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([req1, req2]);
            },
            assertPair: async (res1, res2) => {
                assert.deepEqual([res1.status, res2.status].sort((a, b) => a - b), [200, 409]);

                const { rows: [ds] } = await pool.query(
                    `SELECT real_time_stock FROM public.event_daily_stocks
                     WHERE period_id = $1 AND stock_date = $2::date AND product_id = $3`,
                    [activePeriod.id, dates.today, prodA.id]
                );
                assert.equal(Number(ds.real_time_stock), 20);

                const { rows: [histCnt] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.stock_history
                     WHERE sale_id = $1 AND action = 'SALE_VOID'`,
                    [saleForDoubleVoid.id]
                );
                assert.equal(histCnt.cnt, 1);
            },
        });

        // Race 2a: VOID holds sales FOR UPDATE first vs PATCH -> [200, 409], final status VOID, stock = 20
        const saleForVoidVsPatch = await createPosSaleQty(3); // stock 20 -> 17
        await runTwoWayRace({
            label: 'Race 2a (VOID first vs PATCH)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.sales') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqVoid = fetch(`${raceBaseUrl}/api/v1/sales/${saleForVoidVsPatch.id}/void`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1, void_reason: 'VOID duluan' }),
                });
                requests.push(reqVoid);
                await waitWithTimeout(firstHeld.promise, 4000, 'VOID FOR UPDATE sales');

                const reqPatch = fetch(`${raceBaseUrl}/api/v1/sales/${saleForVoidVsPatch.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1, reason: 'Ubah payment', payment_method: 'QRIS' }),
                });
                requests.push(reqPatch);
                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqVoid, reqPatch]);
            },
            assertPair: async (resVoid, resPatch) => {
                assert.equal(resVoid.status, 200);
                assert.equal(resPatch.status, 409);

                const { rows: [ds] } = await pool.query(
                    `SELECT real_time_stock FROM public.event_daily_stocks
                     WHERE period_id = $1 AND stock_date = $2::date AND product_id = $3`,
                    [activePeriod.id, dates.today, prodA.id]
                );
                assert.equal(Number(ds.real_time_stock), 20);
            },
        });

        // Race 2b: PATCH holds sales FOR UPDATE first vs VOID -> PATCH 200, VOID 409, stock consistent
        const saleForPatchVsVoid = await createPosSaleQty(3); // stock 20 -> 17
        await runTwoWayRace({
            label: 'Race 2b (PATCH first vs VOID)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.sales') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqPatch = fetch(`${raceBaseUrl}/api/v1/sales/${saleForPatchVsVoid.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        version: 1,
                        reason: 'Tambah qty duluan',
                        items: [{ product_id: prodA.id, quantity: 5 }],
                    }),
                });
                requests.push(reqPatch);
                await waitWithTimeout(firstHeld.promise, 4000, 'PATCH FOR UPDATE sales');

                const reqVoid = fetch(`${raceBaseUrl}/api/v1/sales/${saleForPatchVsVoid.id}/void`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1, void_reason: 'VOID kalah race' }),
                });
                requests.push(reqVoid);
                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqPatch, reqVoid]);
            },
            assertPair: async (resPatch, resVoid) => {
                assert.equal(resPatch.status, 200);
                assert.equal(resVoid.status, 409);

                const { rows: [ds] } = await pool.query(
                    `SELECT real_time_stock FROM public.event_daily_stocks
                     WHERE period_id = $1 AND stock_date = $2::date AND product_id = $3`,
                    [activePeriod.id, dates.today, prodA.id]
                );
                assert.equal(Number(ds.real_time_stock), 15); // 20 - 5
            },
        });

        // Clean up Day 2 stocks/deliveries? Keep shrink periods isolated via new clean 2-day periods with ONLY Day 1 stocks!
        // Note: shrinking period A -> B triggers event_daily_stocks conflict first if Day 2 daily_stock exists, so for Range Mutation Guard on `sales`:
        // Use Day 1 (two_days_ago_08_wib) .. Day 1 evening (two_days_ago_18_wib) with EXACT timestamp inside evening window, shrinking to two_days_ago_12_wib!
        async function createSingleDayExactBackfillForShrink(label) {
            const p = await createPeriodViaApi(ownerSession.cookieHeader, {
                eventId: ev.id,
                location: label,
                startsAt: dates.two_days_ago_08_wib,
                endsAt: dates.two_days_ago_18_wib,
            });
            await dispatchAndConfirmStock(ownerSession.cookieHeader, {
                periodId: p.id,
                stockDate: dates.two_days_ago,
                productId: prodA.id,
                qty: 5,
                isHistorical: true,
                receivedAt: `${dates.two_days_ago}T09:00:00+07:00`,
            });
            const bfRes = await apiJson(
                ownerSession.cookieHeader,
                'POST',
                '/api/v1/sales',
                {
                    entry_mode: 'OWNER_EVENT_BACKFILL',
                    entry_reason: 'Backfill pagi',
                    channel_id: eventChannel.id,
                    period_id: p.id,
                    transaction_date: dates.two_days_ago,
                    timing_basis: 'EXACT',
                    transaction_at: `${dates.two_days_ago}T10:00:00+07:00`,
                    payment_method: 'TUNAI',
                    items: [{ product_id: prodA.id, quantity: 2 }],
                },
                { 'Idempotency-Key': `r14-sbf-${randomUUID()}` }
            );
            assert.equal(bfRes.status, 201);
            return { period: p, sale: bfRes.json.data.sale };
        }

        // Verify precondition: moving sale to 15:00 WIB on a period shrunk to 12:00 WIB conflicts specifically on sales table!
        const shrinkFixA = await createSingleDayExactBackfillForShrink('Shrink Sales A');
        const shrinkFixB = await createSingleDayExactBackfillForShrink('Shrink Sales B');

        // Race 3a: PATCH /sales/:id (move to 15:00 WIB) holds event_periods FOR SHARE -> PATCH period (shrink to 12:00 WIB) blocks -> [200, 409]
        await runTwoWayRace({
            label: 'Race 3a (PATCH sale move first vs Shrink period)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') &&
                sql.includes('FOR SHARE') &&
                sql.includes('period_start_wib_date'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqPatchSale = fetch(`${raceBaseUrl}/api/v1/sales/${shrinkFixA.sale.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        version: 1,
                        reason: 'Pindah jam sore 15:00',
                        timing_basis: 'EXACT',
                        transaction_at: `${dates.two_days_ago}T15:00:00+07:00`,
                    }),
                });
                requests.push(reqPatchSale);
                await waitWithTimeout(firstHeld.promise, 4000, 'PATCH sale FOR SHARE event_periods');

                const reqShrink = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkFixA.period.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        version: shrinkFixA.period.version,
                        ends_at: `${dates.two_days_ago}T12:00:00+07:00`,
                    }),
                });
                requests.push(reqShrink);
                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqPatchSale, reqShrink]);
            },
            assertPair: async (resSale, resShrink) => {
                assert.equal(resSale.status, 200);
                assert.equal(resShrink.status, 409);
                const shrinkBody = await resShrink.json();
                assert.match(shrinkBody.message, /penjualan event di luar rentang periode baru/i);
            },
        });

        // Race 3b: Shrink period (to 12:00 WIB) holds event_periods FOR UPDATE first -> PATCH /sales/:id (move to 15:00 WIB) blocks -> [200, 400]
        await runTwoWayRace({
            label: 'Race 3b (Shrink period first vs PATCH sale move)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqShrink = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkFixB.period.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        version: shrinkFixB.period.version,
                        ends_at: `${dates.two_days_ago}T12:00:00+07:00`,
                    }),
                });
                requests.push(reqShrink);
                await waitWithTimeout(firstHeld.promise, 4000, 'Shrink FOR UPDATE event_periods');

                const reqPatchSale = fetch(`${raceBaseUrl}/api/v1/sales/${shrinkFixB.sale.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        version: 1,
                        reason: 'Pindah jam sore 15:00',
                        timing_basis: 'EXACT',
                        transaction_at: `${dates.two_days_ago}T15:00:00+07:00`,
                    }),
                });
                requests.push(reqPatchSale);
                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqShrink, reqPatchSale]);
            },
            assertPair: async (resShrink, resSale) => {
                assert.equal(resShrink.status, 200);
                assert.equal(resSale.status, 400);
                const saleBody = await resSale.json();
                assert.match(saleBody.message, /harus berada dalam rentang periode event/i);
            },
        });
    });

    it('6. PATCH /sales/:id Regresi [M-2] & [H-1]: snackbox HISTORY_DATE & OWNER_OVERRIDE lintas tanggal, multi-row snackbox tanpa id, dan reassignment id snackbox', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner_sb_reg', role: 'SUPERADMIN' });
        const ownerSession = await createSessionForUser(owner.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Snackbox Reg');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Kue Reg A',
            retailPrice: '8000.00',
            hpp: '4000.00',
        });
        const prodB = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Kue Reg B',
            retailPrice: '10000.00',
            hpp: '5000.00',
        });
        const prodC = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Kue Reg C',
            retailPrice: '15000.00',
            hpp: '9000.00',
        });
        const prodD = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Kue Reg D',
            retailPrice: '11000.00',
            hpp: '5500.00',
        });
        const prodE = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Kue Reg E',
            retailPrice: '13000.00',
            hpp: '6500.00',
        });

        // Backdate initial price histories to two_days_ago_08_wib and add Day 2 prices at yesterday_08_wib
        await pool.query(
            `UPDATE public.product_price_histories
             SET effective_at = $2::timestamptz
             WHERE product_id = ANY($1::uuid[])`,
            [[prodA.id, prodB.id, prodC.id], dates.two_days_ago_08_wib]
        );
        await pool.query(
            `INSERT INTO public.product_price_histories (product_id, retail_price, hpp, effective_at, changed_by)
             VALUES
               ($1, 10000.00, 6000.00, $3::timestamptz, $4),
               ($2, 12000.00, 7500.00, $3::timestamptz, $4)`,
            [prodA.id, prodB.id, dates.yesterday_08_wib, owner.id]
        );

        const onlineChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Online SB Reg', 'ONLINE');

        // Snackbox with v1 (prodA x 2, pkg 1500) -> backdated two_days_ago, and v2 (prodA x 1 + prodC x 1, pkg 2500) -> yesterday
        const sb = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Paket Cross Date',
            packagingCost: '1500.00',
            items: [{ product_id: prodA.id, quantity: 2 }],
        });
        const { rows: [v1] } = await pool.query(
            `UPDATE public.snackbox_versions
             SET effective_at = $2::timestamptz
             WHERE snackbox_id = $1
             RETURNING id`,
            [sb.id, dates.two_days_ago_08_wib]
        );

        const sbUpdate = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/snackboxes/${sb.id}`,
            {
                version: sb.version,
                packaging_cost: '2500.00',
                items: [
                    { product_id: prodA.id, quantity: 1 },
                    { product_id: prodC.id, quantity: 1 },
                ],
            }
        );
        assert.equal(sbUpdate.status, 200);
        const { rows: [v2] } = await pool.query(
            `UPDATE public.snackbox_versions
             SET effective_at = $3::timestamptz
             WHERE snackbox_id = $1 AND id <> $2
             RETURNING id`,
            [sb.id, v1.id, dates.yesterday_08_wib]
        );

        // A) HISTORY_DATE cross-day move (two_days_ago -> yesterday) without items
        const histSaleRes = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.two_days_ago,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ snackbox_id: sb.id, quantity: 2, unit_price: '30000.00' }],
            },
            { 'Idempotency-Key': `sb-hist-move-${randomUUID()}` }
        );
        assert.equal(histSaleRes.status, 201);
        const histSale = histSaleRes.json.data.sale;
        assert.equal(histSale.items[0].snackbox_version_id, v1.id);
        assert.equal(histSale.items[0].unit_hpp, '9500.00'); // 2*4000 + 1500

        const histMoveRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${histSale.id}`,
            {
                version: 1,
                reason: 'Pindah tanggal ke hari 2 (HISTORY_DATE)',
                transaction_date: dates.yesterday,
            }
        );
        assert.equal(histMoveRes.status, 200);
        const movedHistSale = histMoveRes.json.data.sale;
        assert.equal(movedHistSale.items[0].id, histSale.items[0].id);
        assert.equal(movedHistSale.items[0].snackbox_version_id, v2.id);
        assert.equal(movedHistSale.items[0].composition_basis, 'HISTORY_DATE');
        assert.equal(movedHistSale.items[0].packaging_cost_per_package, '2500.00');
        assert.equal(movedHistSale.items[0].unit_hpp, '17500.00'); // 1*6000 + 1*9000 + 2500
        assert.equal(movedHistSale.total_hpp, '35000.00');

        // B) OWNER_OVERRIDE cross-day move (two_days_ago -> yesterday) without items
        const ovrSaleRes = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.two_days_ago,
                timing_basis: 'DATE_ONLY',
                payment_method: 'QRIS',
                items: [
                    {
                        snackbox_id: sb.id,
                        quantity: 1,
                        unit_price: '28000.00',
                        components: [{ product_id: prodB.id, quantity_per_package: 2 }],
                    },
                ],
            },
            { 'Idempotency-Key': `sb-ovr-move-${randomUUID()}` }
        );
        assert.equal(ovrSaleRes.status, 201);
        const ovrSale = ovrSaleRes.json.data.sale;
        assert.equal(ovrSale.items[0].composition_basis, 'OWNER_OVERRIDE');
        assert.equal(ovrSale.items[0].unit_hpp, '11500.00'); // 2*5000 + 1500

        const ovrMoveRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${ovrSale.id}`,
            {
                version: 1,
                reason: 'Pindah tanggal ke hari 2 (OWNER_OVERRIDE)',
                transaction_date: dates.yesterday,
            }
        );
        assert.equal(ovrMoveRes.status, 200);
        const movedOvrSale = ovrMoveRes.json.data.sale;
        assert.equal(movedOvrSale.items[0].id, ovrSale.items[0].id);
        assert.equal(movedOvrSale.items[0].composition_basis, 'OWNER_OVERRIDE');
        assert.equal(movedOvrSale.items[0].packaging_cost_per_package, '2500.00');
        assert.equal(movedOvrSale.items[0].components.length, 1);
        assert.equal(movedOvrSale.items[0].components[0].product_id, prodB.id);
        assert.equal(movedOvrSale.items[0].unit_hpp, '17500.00'); // 2*7500 + 2500

        // C) [H-1] Regression 1: multi-row same snackbox_id without item.id after master introduces brand-new prodD
        const sbMulti = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Paket Multi Row',
            packagingCost: '1000.00',
            items: [{ product_id: prodA.id, quantity: 1 }],
        });
        const multiCreateRes = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [
                    { snackbox_id: sbMulti.id, quantity: 1, unit_price: '20000.00' },
                    { snackbox_id: sbMulti.id, quantity: 2, unit_price: '18000.00' },
                ],
            },
            { 'Idempotency-Key': `sb-multi-${randomUUID()}` }
        );
        assert.equal(multiCreateRes.status, 201);
        const multiSale = multiCreateRes.json.data.sale;

        const sbMultiUpdate = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/snackboxes/${sbMulti.id}`,
            {
                version: sbMulti.version,
                items: [{ product_id: prodD.id, quantity: 1 }],
            }
        );
        assert.equal(sbMultiUpdate.status, 200);

        const multiPatchRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${multiSale.id}`,
            {
                version: 1,
                reason: 'Koreksi multi-row snackbox tanpa ID',
                items: [
                    { snackbox_id: sbMulti.id, quantity: 3, unit_price: '21000.00' },
                    { snackbox_id: sbMulti.id, quantity: 1, unit_price: '19000.00' },
                ],
            }
        );
        assert.equal(multiPatchRes.status, 200);
        const multiPatched = multiPatchRes.json.data.sale;
        assert.equal(multiPatched.items.length, 2);
        assert.equal(multiPatched.items[0].components[0].product_id, prodD.id);
        assert.equal(multiPatched.items[1].components[0].product_id, prodD.id);

        // D) [H-1] Regression 2: ID reassigned from SB -> Product AND new SB without ID after master switches to prodE
        const sbReassign = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Paket Reassign',
            packagingCost: '1000.00',
            items: [{ product_id: prodA.id, quantity: 1 }],
        });
        const reassignCreateRes = await apiJson(
            ownerSession.cookieHeader,
            'POST',
            '/api/v1/sales',
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ snackbox_id: sbReassign.id, quantity: 1, unit_price: '22000.00' }],
            },
            { 'Idempotency-Key': `sb-reass-${randomUUID()}` }
        );
        assert.equal(reassignCreateRes.status, 201);
        const reassignSale = reassignCreateRes.json.data.sale;
        const origSbItemId = reassignSale.items[0].id;

        const sbReassignUpdate = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/snackboxes/${sbReassign.id}`,
            {
                version: sbReassign.version,
                items: [{ product_id: prodE.id, quantity: 1 }],
            }
        );
        assert.equal(sbReassignUpdate.status, 200);

        const reassignPatchRes = await apiJson(
            ownerSession.cookieHeader,
            'PATCH',
            `/api/v1/sales/${reassignSale.id}`,
            {
                version: 1,
                reason: 'Ubah ID lama jadi produk satuan dan tambah snackbox baru',
                items: [
                    { id: origSbItemId, product_id: prodB.id, quantity: 2, unit_price: '12000.00' },
                    { snackbox_id: sbReassign.id, quantity: 1, unit_price: '25000.00' },
                ],
            }
        );
        assert.equal(reassignPatchRes.status, 200);
        const reassigned = reassignPatchRes.json.data.sale;
        assert.equal(reassigned.items.length, 2);
        const productRow = reassigned.items.find((it) => it.id === origSbItemId);
        const snackboxRow = reassigned.items.find((it) => it.snackbox_id === sbReassign.id);
        assert.ok(productRow);
        assert.equal(productRow.item_type, 'PRODUCT');
        assert.equal(productRow.product_id, prodB.id);
        assert.ok(snackboxRow);
        assert.equal(snackboxRow.components[0].product_id, prodE.id);
    });
});
