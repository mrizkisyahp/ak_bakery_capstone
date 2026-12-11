const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_stk_${Date.now()}`;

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
    return createTestPool({ applicationName });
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
    throw new Error(`Timeout (${timeoutMs}ms) menunggu backend race terblokir di PostgreSQL`);
}

describe('Integration: Slice 11 (Event Daily Stocks, Deliveries, Confirmation Flow & Stock History)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;

    const createdUserIds = new Set();
    const createdCategoryIds = new Set();
    const createdProductIds = new Set();
    const createdEventIds = new Set();
    const createdPeriodIds = new Set();
    const createdAssignmentIds = new Set();

    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceCategories = new Set();
    const unconfirmedRaceProducts = new Set();
    const unconfirmedRaceEvents = new Set();
    const unconfirmedRacePeriods = new Set();
    const unconfirmedRaceAssignments = new Set();

    async function getWibDates() {
        const { rows: [row] } = await pool.query(
            `SELECT
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date - 3), 'YYYY-MM-DD') AS d_minus_3,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date - 2), 'YYYY-MM-DD') AS d_minus_2,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date - 1), 'YYYY-MM-DD') AS yesterday,
                to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date + 1), 'YYYY-MM-DD') AS tomorrow,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date + 2), 'YYYY-MM-DD') AS d_plus_2`
        );
        return row;
    }

    async function createTestUser({
        suffix,
        role = 'SUPERADMIN',
        isActive = true,
        mustChangePassword = false,
    }) {
        const id = randomUUID();
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${username}@example.test`;

        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address,
                role, is_active, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
                id,
                `User ${suffix}`,
                username,
                email,
                dummyHash,
                '08123456789',
                'Jl. Melati No. 5',
                role,
                isActive,
                mustChangePassword,
            ]
        );
        createdUserIds.add(id);
        return { id, username, email, role };
    }

    async function insertActiveSession(userId) {
        const rawToken = generateToken();
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
        const cookieName = loadAuthConfig().sessionCookieName;

        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, $3)
             RETURNING id`,
            [userId, hashToken(rawToken), expiresAt]
        );

        return {
            sessionId: session.id,
            cookieHeader: `${cookieName}=${rawToken}`,
        };
    }

    async function createTestCategory(suffix) {
        const id = randomUUID();
        await pool.query(
            `INSERT INTO public.product_categories (id, name)
             VALUES ($1, $2)`,
            [id, `${TEST_PREFIX}_cat_${suffix}`]
        );
        createdCategoryIds.add(id);
        return id;
    }

    async function createTestProduct({
        categoryId,
        actorId,
        suffix,
        isActive = true,
        canSellIndividually = true,
    }) {
        const id = randomUUID();
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query(`SELECT set_config('app.current_actor_id', $1, true)`, [actorId]);
            await client.query(
                `INSERT INTO public.products (
                    id, product_category_id, name, retail_price, hpp,
                    is_active, can_sell_individually
                 )
                 VALUES ($1, $2, $3, 15000.00, 8000.00, $4, $5)`,
                [id, categoryId, `${TEST_PREFIX}_prod_${suffix}`, isActive, canSellIndividually]
            );
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }
        createdProductIds.add(id);
        return id;
    }

    async function createTestEventAndPeriod({
        suffix,
        isActive = true,
        startsAt,
        endsAt,
        location = 'Hall Utama',
    }) {
        const eventId = randomUUID();
        const periodId = randomUUID();
        await pool.query(
            `INSERT INTO public.events (id, name, is_active)
             VALUES ($1, $2, $3)`,
            [eventId, `${TEST_PREFIX}_evt_${suffix}`, isActive]
        );
        createdEventIds.add(eventId);

        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5)`,
            [periodId, eventId, startsAt, endsAt, location]
        );
        createdPeriodIds.add(periodId);
        return { eventId, periodId };
    }

    async function assignSpgToPeriod({
        periodId,
        spgId,
        assignedBy,
        startsAtSql = 'now() - interval \'2 hours\'',
        endsAtSql = 'now() + interval \'6 hours\'',
    }) {
        const assignId = randomUUID();
        await pool.query(
            `INSERT INTO public.event_assignments (id, period_id, user_id, starts_at, ends_at, assigned_by)
             VALUES ($1, $2, $3, ${startsAtSql}, ${endsAtSql}, $4)`,
            [assignId, periodId, spgId, assignedBy]
        );
        createdAssignmentIds.add(assignId);
        return assignId;
    }

    async function cleanupFixtures({
        userIds,
        categoryIds,
        productIds,
        eventIds,
        periodIds,
        assignmentIds,
    }) {
        if (periodIds.length > 0 || productIds.length > 0 || userIds.length > 0) {
            await pool.query(
                `DELETE FROM public.stock_history
                 WHERE actor_id = ANY($1::uuid[])
                    OR daily_stock_id IN (
                        SELECT id FROM public.event_daily_stocks
                        WHERE period_id = ANY($2::uuid[]) OR product_id = ANY($3::uuid[])
                    )`,
                [userIds, periodIds, productIds]
            );
            await pool.query(
                `DELETE FROM public.stock_delivery_items
                 WHERE daily_stock_id IN (
                        SELECT id FROM public.event_daily_stocks
                        WHERE period_id = ANY($1::uuid[]) OR product_id = ANY($2::uuid[])
                    )
                    OR delivery_id IN (
                        SELECT id FROM public.stock_deliveries
                        WHERE period_id = ANY($1::uuid[]) OR sent_by = ANY($3::uuid[])
                    )`,
                [periodIds, productIds, userIds]
            );
            await pool.query(
                `DELETE FROM public.stock_deliveries
                 WHERE period_id = ANY($1::uuid[]) OR sent_by = ANY($2::uuid[])`,
                [periodIds, userIds]
            );
            await pool.query(
                `DELETE FROM public.event_daily_stocks
                 WHERE period_id = ANY($1::uuid[]) OR product_id = ANY($2::uuid[])`,
                [periodIds, productIds]
            );
        }

        if (userIds.length > 0) {
            const scopes = userIds.map((id) => `user:${id}`);
            await pool.query(
                `DELETE FROM public.idempotency_records
                 WHERE actor_scope = ANY($1::text[])`,
                [scopes]
            );
        }

        if (assignmentIds.length > 0 || periodIds.length > 0 || userIds.length > 0) {
            await pool.query(
                `DELETE FROM public.event_assignments
                 WHERE id = ANY($1::uuid[])
                    OR period_id = ANY($2::uuid[])
                    OR user_id = ANY($3::uuid[])
                    OR assigned_by = ANY($3::uuid[])`,
                [assignmentIds, periodIds, userIds]
            );
        }

        if (periodIds.length > 0 || eventIds.length > 0) {
            await pool.query(
                `DELETE FROM public.event_periods
                 WHERE id = ANY($1::uuid[]) OR event_id = ANY($2::uuid[])`,
                [periodIds, eventIds]
            );
        }

        if (eventIds.length > 0) {
            await pool.query('DELETE FROM public.events WHERE id = ANY($1::uuid[])', [eventIds]);
        }

        if (productIds.length > 0 || userIds.length > 0) {
            await pool.query(
                `DELETE FROM public.product_price_histories
                 WHERE product_id = ANY($1::uuid[]) OR changed_by = ANY($2::uuid[])`,
                [productIds, userIds]
            );
        }

        if (productIds.length > 0 || categoryIds.length > 0) {
            await pool.query(
                `DELETE FROM public.products
                 WHERE id = ANY($1::uuid[]) OR product_category_id = ANY($2::uuid[])`,
                [productIds, categoryIds]
            );
        }

        if (categoryIds.length > 0) {
            await pool.query('DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])', [
                categoryIds,
            ]);
        }

        if (userIds.length > 0) {
            await pool.query('DELETE FROM public.audit_logs WHERE actor_id = ANY($1::uuid[])', [
                userIds,
            ]);
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [
                userIds,
            ]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [userIds]);
        }
    }

    before(async () => {
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
        dummyHash = await hashPassword('StockTest123!');
    });

    afterEach(async () => {
        const userIds = [...createdUserIds].filter((id) => !unconfirmedRaceUsers.has(id));
        const categoryIds = [...createdCategoryIds].filter(
            (id) => !unconfirmedRaceCategories.has(id)
        );
        const productIds = [...createdProductIds].filter((id) => !unconfirmedRaceProducts.has(id));
        const eventIds = [...createdEventIds].filter((id) => !unconfirmedRaceEvents.has(id));
        const periodIds = [...createdPeriodIds].filter((id) => !unconfirmedRacePeriods.has(id));
        const assignmentIds = [...createdAssignmentIds].filter(
            (id) => !unconfirmedRaceAssignments.has(id)
        );

        await cleanupFixtures({
            userIds,
            categoryIds,
            productIds,
            eventIds,
            periodIds,
            assignmentIds,
        });

        for (const id of userIds) createdUserIds.delete(id);
        for (const id of categoryIds) createdCategoryIds.delete(id);
        for (const id of productIds) createdProductIds.delete(id);
        for (const id of eventIds) createdEventIds.delete(id);
        for (const id of periodIds) createdPeriodIds.delete(id);
        for (const id of assignmentIds) createdAssignmentIds.delete(id);
    });

    after(async () => {
        if (unconfirmedRaceUsers.size > 0) {
            const firstErr = [...unconfirmedRaceUsers.values()][0];
            await closeServerFn?.();
            throw firstErr;
        }
        await closeServerFn?.();
    });

    it('RBAC D2 (ADMIN 403 pre-validation), isolasi periode SPG, CSRF Origin, & no-store headers', async () => {
        const dates = await getWibDates();
        const owner = await createTestUser({ suffix: 'rbac_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'rbac_admin', role: 'ADMIN' });
        const spg1 = await createTestUser({ suffix: 'rbac_spg1', role: 'SPG' });
        const spg2 = await createTestUser({ suffix: 'rbac_spg2', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spg1Session = await insertActiveSession(spg1.id);
        const spg2Session = await insertActiveSession(spg2.id);

        const catId = await createTestCategory('rbac');
        const prodId = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'rbac' });

        const p1 = await createTestEventAndPeriod({
            suffix: 'rbac_1',
            startsAt: `${dates.yesterday}T00:00:00+07:00`,
            endsAt: `${dates.d_plus_2}T00:00:00+07:00`,
            location: 'Booth 1',
        });
        const p2 = await createTestEventAndPeriod({
            suffix: 'rbac_2',
            startsAt: `${dates.yesterday}T00:00:00+07:00`,
            endsAt: `${dates.d_plus_2}T00:00:00+07:00`,
            location: 'Booth 2',
        });

        await assignSpgToPeriod({ periodId: p1.periodId, spgId: spg1.id, assignedBy: owner.id });

        // Owner dispatch ke period 1 dan period 2
        const resDisp1 = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `rbac-disp-1-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: p1.periodId,
                target_date: dates.today,
                items: [{ product_id: prodId, quantity: 10 }],
            }),
        });
        assert.equal(resDisp1.status, 201);
        assert.match(resDisp1.headers.get('cache-control') || '', /no-store/);
        const delivery1 = (await resDisp1.json()).data.delivery;
        const item1Id = delivery1.items[0].id;
        const stock1Id = delivery1.items[0].daily_stock_id;

        const resDisp2 = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `rbac-disp-2-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: p2.periodId,
                target_date: dates.today,
                items: [{ product_id: prodId, quantity: 5 }],
            }),
        });
        assert.equal(resDisp2.status, 201);
        const delivery2 = (await resDisp2.json()).data.delivery;
        const item2Id = delivery2.items[0].id;
        const stock2Id = delivery2.items[0].daily_stock_id;

        // ADMIN mendapat 403 pre-validasi bahkan dengan payload invalid/tanpa Idempotency-Key
        const adminChecks = [
            ['GET', '/api/v1/event-daily-stocks'],
            ['GET', `/api/v1/event-daily-stocks/${stock1Id}`],
            ['GET', `/api/v1/event-daily-stocks/${stock1Id}/history`],
            ['POST', `/api/v1/event-daily-stocks/${stock1Id}/correct`, { bad: true }],
            ['GET', '/api/v1/stock-deliveries'],
            ['GET', `/api/v1/stock-deliveries/${delivery1.id}`],
            ['POST', '/api/v1/stock-deliveries', { bad: true }],
            ['GET', `/api/v1/stock-delivery-items/${item1Id}`],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/confirm`, { bad: true }],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/report-discrepancy`, { bad: true }],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/revise`, { bad: true }],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/cancel`, { bad: true }],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/reschedule`, { bad: true }],
        ];
        for (const [method, path, body] of adminChecks) {
            const res = await fetch(`${baseUrl}${path}`, {
                method,
                headers: {
                    ...(body ? { 'Content-Type': 'application/json', Origin: ORIGIN } : {}),
                    Cookie: adminSession.cookieHeader,
                },
                body: body ? JSON.stringify(body) : undefined,
            });
            assert.equal(res.status, 403, `ADMIN harus 403 di ${method} ${path}`);
        }

        // SPG2 tanpa penugasan -> 403
        const spg2List = await fetch(`${baseUrl}/api/v1/event-daily-stocks`, {
            headers: { Cookie: spg2Session.cookieHeader },
        });
        assert.equal(spg2List.status, 403);

        const spg2History = await fetch(
            `${baseUrl}/api/v1/event-daily-stocks/${stock1Id}/history`,
            { headers: { Cookie: spg2Session.cookieHeader } }
        );
        assert.equal(spg2History.status, 403);

        // SPG1 dengan penugasan aktif pada p1 -> 200 pada /history milik p1 & bebas kebocoran HPP/PII/operation_key
        const spg1OwnHistoryRes = await fetch(
            `${baseUrl}/api/v1/event-daily-stocks/${stock1Id}/history`,
            { headers: { Cookie: spg1Session.cookieHeader } }
        );
        assert.equal(spg1OwnHistoryRes.status, 200);
        assert.match(spg1OwnHistoryRes.headers.get('cache-control') || '', /no-store/);
        const spg1OwnHistoryText = await spg1OwnHistoryRes.text();
        assert.doesNotMatch(
            spg1OwnHistoryText,
            /"(hpp|packaging_cost|estimated_hpp|product_code|password|email|phone_number|operation_key)"/i
        );
        const spg1OwnHistoryBody = JSON.parse(spg1OwnHistoryText).data;
        assert.equal(spg1OwnHistoryBody.daily_stock.id, stock1Id);
        assert.equal(spg1OwnHistoryBody.daily_stock.retail_price, '15000.00');
        assert.ok(typeof spg1OwnHistoryBody.daily_stock.category_name === 'string');
        assert.equal(spg1OwnHistoryBody.daily_stock.primary_image_url, null);
        assert.ok(spg1OwnHistoryBody.history.length >= 1);
        assert.equal(spg1OwnHistoryBody.history[0].actor_id, null);
        assert.equal(spg1OwnHistoryBody.history[0].actor_username, null);
        assert.equal(spg1OwnHistoryBody.history[0].reason, null);

        // SPG1 aktif mendapat 404 untuk UUID valid yang tidak ada dan 400 untuk UUID tidak valid
        const spg1MissingHistoryRes = await fetch(
            `${baseUrl}/api/v1/event-daily-stocks/${randomUUID()}/history`,
            { headers: { Cookie: spg1Session.cookieHeader } }
        );
        assert.equal(spg1MissingHistoryRes.status, 404);

        const spg1InvalidHistoryIdRes = await fetch(
            `${baseUrl}/api/v1/event-daily-stocks/not-a-uuid/history`,
            { headers: { Cookie: spg1Session.cookieHeader } }
        );
        assert.equal(spg1InvalidHistoryIdRes.status, 400);

        // SPG1 dilarang endpoint mutasi/koreksi khusus owner (403)
        for (const [method, path, body] of [
            ['POST', '/api/v1/stock-deliveries', { period_id: p1.periodId }],
            ['POST', `/api/v1/event-daily-stocks/${stock1Id}/correct`, { version: 1, initial_stock: 5, reason: 'x' }],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/revise`, { version: 1, quantity: 5, reason: 'x' }],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/cancel`, { version: 1, cancel_reason: 'x' }],
            ['POST', `/api/v1/stock-delivery-items/${item1Id}/reschedule`, { version: 1, target_date: dates.tomorrow, reason: 'x' }],
        ]) {
            const res = await fetch(`${baseUrl}${path}`, {
                method,
                headers: {
                    ...(body ? { 'Content-Type': 'application/json', Origin: ORIGIN } : {}),
                    Cookie: spg1Session.cookieHeader,
                },
                body: body ? JSON.stringify(body) : undefined,
            });
            assert.equal(res.status, 403, `SPG1 harus 403 di ${method} ${path}`);
        }

        // SPG1 dilarang melihat / mengonfirmasi data milik periode lain (403)
        for (const path of [
            `/api/v1/event-daily-stocks?period_id=${p2.periodId}`,
            `/api/v1/event-daily-stocks/${stock2Id}`,
            `/api/v1/event-daily-stocks/${stock2Id}/history`,
            `/api/v1/stock-deliveries?period_id=${p2.periodId}`,
            `/api/v1/stock-deliveries/${delivery2.id}`,
            `/api/v1/stock-delivery-items/${item2Id}`,
        ]) {
            const res = await fetch(`${baseUrl}${path}`, {
                headers: { Cookie: spg1Session.cookieHeader },
            });
            assert.equal(res.status, 403, `SPG1 harus 403 lintas periode di GET ${path}`);
        }

        const spg1ConfirmOther = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${item2Id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spg1Session.cookieHeader,
                },
                body: JSON.stringify({ version: 1 }),
            }
        );
        assert.equal(spg1ConfirmOther.status, 403);

        // Origin CSRF check
        const missingOrigin = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${item1Id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Cookie: spg1Session.cookieHeader,
                },
                body: JSON.stringify({ version: 1 }),
            }
        );
        assert.equal(missingOrigin.status, 403);
    });

    it('Alur lengkap dispatch (idempotency replay + guard), live confirm SPG, selisih NEEDS_REVIEW -> revise -> confirm, cancel, reschedule (1 operation_key), koreksi stok, & Range Mutation Guard', async () => {
        const dates = await getWibDates();
        const owner = await createTestUser({ suffix: 'flow_owner', role: 'SUPERADMIN' });
        const spg = await createTestUser({ suffix: 'flow_spg', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);
        const spgSession = await insertActiveSession(spg.id);

        const catId = await createTestCategory('flow');
        const prodA = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'A' });
        const prodB = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'B' });
        const prodPkgOnly = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'pkgonly',
            canSellIndividually: false,
        });
        const prodInactive = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'inactive',
            isActive: false,
        });

        const { periodId } = await createTestEventAndPeriod({
            suffix: 'flow',
            startsAt: `${dates.yesterday}T00:00:00+07:00`,
            endsAt: `${dates.d_plus_2}T00:00:00+07:00`,
            location: 'Hall A',
        });
        const flowAssignId = await assignSpgToPeriod({
            periodId,
            spgId: spg.id,
            assignedBy: owner.id,
        });

        // 1. Tolak missing Idempotency-Key, can_sell_individually=false, inactive product, target_date di luar periode
        const noKey = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.today,
                items: [{ product_id: prodA, quantity: 10 }],
            }),
        });
        assert.equal(noKey.status, 400);

        const badPkg = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `flow-badpkg-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.today,
                items: [{ product_id: prodPkgOnly, quantity: 10 }],
            }),
        });
        assert.equal(badPkg.status, 400);

        const badInactive = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `flow-badinact-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.today,
                items: [{ product_id: prodInactive, quantity: 10 }],
            }),
        });
        assert.equal(badInactive.status, 400);

        const outOfPeriod = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `flow-oob-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.d_minus_2,
                items: [{ product_id: prodA, quantity: 10 }],
            }),
        });
        assert.equal(outOfPeriod.status, 400);

        // 2. Dispatch multi-produk valid + Idempotency replay + payload mismatch 409
        const dispKey = `flow-disp-${Date.now()}`;
        const dispPayload = {
            period_id: periodId,
            target_date: dates.today,
            dispatch_note: 'Kloter pagi',
            items: [
                { product_id: prodA, quantity: 30 },
                { product_id: prodB, quantity: 12 },
            ],
        };
        const dispRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': dispKey,
            },
            body: JSON.stringify(dispPayload),
        });
        assert.equal(dispRes.status, 201);
        assert.equal(dispRes.headers.get('idempotency-replayed'), null);
        const delivery = (await dispRes.json()).data.delivery;
        assert.equal(delivery.status, 'IN_TRANSIT');
        assert.equal(delivery.items.length, 2);

        const itemA = delivery.items.find((i) => i.product_id === prodA);
        const itemB = delivery.items.find((i) => i.product_id === prodB);
        assert.equal(itemA.daily_stock.initial_stock, 30);
        assert.equal(itemA.daily_stock.real_time_stock, 0);

        // Replay dengan key & payload identik -> tidak boleh menambah initial_stock lagi
        const replayRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': dispKey,
            },
            body: JSON.stringify(dispPayload),
        });
        assert.equal(replayRes.status, 201);
        assert.equal(replayRes.headers.get('idempotency-replayed'), 'true');
        const replayedDelivery = (await replayRes.json()).data.delivery;
        assert.equal(replayedDelivery.id, delivery.id);

        // Key sama payload beda -> 409
        const conflictKeyRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': dispKey,
            },
            body: JSON.stringify({
                ...dispPayload,
                dispatch_note: 'Berbeda',
            }),
        });
        assert.equal(conflictKeyRes.status, 409);

        // 3. SPG konfirmasi item A -> RECEIVED, real_time_stock bertambah tepat 1x, header menjadi PARTIALLY_RECEIVED
        const confirmARes = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemA.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({ version: itemA.version }),
            }
        );
        assert.equal(confirmARes.status, 200);
        const confirmedA = (await confirmARes.json()).data.delivery_item;
        assert.equal(confirmedA.status, 'RECEIVED');
        assert.equal(confirmedA.received_on, dates.today);
        assert.ok(confirmedA.received_at !== null);
        assert.equal(confirmedA.confirmed_by, spg.id);
        assert.equal(confirmedA.confirmed_by_username, spg.username);
        assert.equal(confirmedA.daily_stock.initial_stock, 30);
        assert.equal(confirmedA.daily_stock.real_time_stock, 30);

        // Konfirmasi ulang -> 409
        const doubleConfirm = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemA.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({ version: confirmedA.version }),
            }
        );
        assert.equal(doubleConfirm.status, 409);

        // Item RECEIVED bersifat immutable terhadap cancel & reschedule
        const cancelReceived = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemA.id}/cancel`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ version: confirmedA.version, cancel_reason: 'Tes' }),
            }
        );
        assert.equal(cancelReceived.status, 409);

        // 4. SPG laporkan selisih item B -> NEEDS_REVIEW (real_time_stock tetap 0)
        const reportRes = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemB.id}/report-discrepancy`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: itemB.version,
                    reported_quantity: 10,
                    review_note: '2 dus penyok di perjalanan',
                }),
            }
        );
        assert.equal(reportRes.status, 200);
        const reportedB = (await reportRes.json()).data.delivery_item;
        assert.equal(reportedB.status, 'NEEDS_REVIEW');
        assert.equal(reportedB.reported_quantity, 10);
        assert.equal(reportedB.daily_stock.real_time_stock, 0);

        // Cek header derivasi NEEDS_REVIEW
        const getDeliv1 = await fetch(`${baseUrl}/api/v1/stock-deliveries/${delivery.id}`, {
            headers: { Cookie: spgSession.cookieHeader },
        });
        assert.equal(getDeliv1.status, 200);
        assert.equal((await getDeliv1.json()).data.delivery.status, 'NEEDS_REVIEW');

        // Confirm pada NEEDS_REVIEW ditolak 409
        const confirmNeedsReview = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemB.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({ version: reportedB.version }),
            }
        );
        assert.equal(confirmNeedsReview.status, 409);

        // 5. Owner revisi item B menjadi 10 (+delta = -2 ke initial_stock) -> status kembali IN_TRANSIT
        const reviseRes = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemB.id}/revise`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: reportedB.version,
                    quantity: 10,
                    reason: 'Sesuai laporan fisik SPG',
                }),
            }
        );
        assert.equal(reviseRes.status, 200);
        const revisedB = (await reviseRes.json()).data.delivery_item;
        assert.equal(revisedB.status, 'IN_TRANSIT');
        assert.equal(revisedB.quantity, 10);
        assert.equal(revisedB.reported_quantity, null);
        assert.equal(revisedB.review_note, null);
        assert.equal(revisedB.daily_stock.initial_stock, 10);
        assert.equal(revisedB.daily_stock.real_time_stock, 0);

        // SPG konfirmasi ulang item B -> real_time_stock = 10 & header RECEIVED
        const confirmBRes = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemB.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({ version: revisedB.version }),
            }
        );
        assert.equal(confirmBRes.status, 200);
        const confirmedB = (await confirmBRes.json()).data.delivery_item;
        assert.equal(confirmedB.daily_stock.real_time_stock, 10);

        const getDeliv2 = await fetch(`${baseUrl}/api/v1/stock-deliveries/${delivery.id}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(getDeliv2.status, 200);
        assert.equal((await getDeliv2.json()).data.delivery.status, 'RECEIVED');

        // 6. Reschedule pending & Cancel pending (pakai dispatch baru untuk besok)
        const dispTomorrowRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `flow-tmrw-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.tomorrow,
                items: [
                    { product_id: prodA, quantity: 14 },
                    { product_id: prodB, quantity: 6 },
                ],
            }),
        });
        assert.equal(dispTomorrowRes.status, 201);
        const delivTomorrow = (await dispTomorrowRes.json()).data.delivery;
        const pendA = delivTomorrow.items.find((i) => i.product_id === prodA);
        const pendB = delivTomorrow.items.find((i) => i.product_id === prodB);

        // SPG dilarang konfirmasi target masa depan -> 400
        const futureConfirm = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${pendA.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({ version: pendA.version }),
            }
        );
        assert.equal(futureConfirm.status, 400);

        // Reschedule pendA dari tomorrow ke today -> initial_stock tomorrow = 0, today = 30+14 = 44, real_time_stock tetap 30!
        const reschedRes = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${pendA.id}/reschedule`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: pendA.version,
                    target_date: dates.today,
                    reason: 'Dimajukan untuk hari ini',
                }),
            }
        );
        assert.equal(reschedRes.status, 200);
        const reschedData = (await reschedRes.json()).data;
        assert.equal(reschedData.origin_daily_stock.stock_date, dates.tomorrow);
        assert.equal(reschedData.origin_daily_stock.initial_stock, 0);
        assert.equal(reschedData.origin_daily_stock.real_time_stock, 0);
        assert.equal(reschedData.destination_daily_stock.stock_date, dates.today);
        assert.equal(reschedData.destination_daily_stock.initial_stock, 44);
        assert.equal(reschedData.destination_daily_stock.real_time_stock, 30);

        // Pastikan tepat 2 baris stock_history memakai 1 operation_key yang sama
        const { rows: reschedHistory } = await pool.query(
            `SELECT daily_stock_id, action, operation_key
             FROM public.stock_history
             WHERE delivery_item_id = $1
               AND action IN ('DELIVERY_RESCHEDULE_OUT', 'DELIVERY_RESCHEDULE_IN')
             ORDER BY action ASC`,
            [pendA.id]
        );
        assert.equal(reschedHistory.length, 2);
        assert.equal(reschedHistory[0].operation_key, reschedHistory[1].operation_key);

        // Cancel pendB (tomorrow) -> initial_stock tomorrow prodB turun dari 6 -> 0
        const cancelRes = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${pendB.id}/cancel`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: pendB.version,
                    cancel_reason: 'Kurir batal kirim',
                }),
            }
        );
        assert.equal(cancelRes.status, 200);
        const cancelledB = (await cancelRes.json()).data.delivery_item;
        assert.equal(cancelledB.status, 'CANCELLED');
        assert.equal(cancelledB.daily_stock.initial_stock, 0);
        assert.equal(cancelledB.cancelled_by_username, owner.username);

        // 7. Owner koreksi stok teraudit + GET /:id/history
        const correctRes = await fetch(
            `${baseUrl}/api/v1/event-daily-stocks/${itemB.daily_stock_id}/correct`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: confirmedB.daily_stock.version,
                    real_time_stock: 9,
                    reason: '1 pcs jatuh di booth',
                }),
            }
        );
        assert.equal(correctRes.status, 200);
        const correctedStock = (await correctRes.json()).data.daily_stock;
        assert.equal(correctedStock.real_time_stock, 9);

        const histRes = await fetch(
            `${baseUrl}/api/v1/event-daily-stocks/${itemB.daily_stock_id}/history`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(histRes.status, 200);
        const histBody = (await histRes.json()).data;
        assert.deepEqual(
            histBody.history.map((h) => h.action).sort(),
            ['DELIVERY_DISPATCH', 'DELIVERY_RECEIVE', 'DELIVERY_REVISE', 'STOCK_CORRECTION']
        );

        // 7b. Happy-path GET endpoints (200) untuk SUPERADMIN & SPG + zero kebocoran hpp/retail_price/PII
        for (const [label, cookie] of [
            ['SUPERADMIN', ownerSession.cookieHeader],
            ['SPG', spgSession.cookieHeader],
        ]) {
            const listStocksRes = await fetch(
                `${baseUrl}/api/v1/event-daily-stocks?period_id=${periodId}&product_id=${prodA}&from_date=${dates.today}&to_date=${dates.tomorrow}&sort_by=product_name&sort_order=asc`,
                { headers: { Cookie: cookie } }
            );
            assert.equal(listStocksRes.status, 200, `${label} GET /event-daily-stocks harus 200`);
            const listStocksBody = await listStocksRes.json();
            assert.ok(listStocksBody.data.daily_stocks.length >= 1);
            assert.equal(listStocksBody.data.daily_stocks[0].retail_price, '15000.00');
            assert.ok(typeof listStocksBody.data.daily_stocks[0].category_name === 'string');
            assert.equal(listStocksBody.data.daily_stocks[0].primary_image_url, null);
            assert.doesNotMatch(
                JSON.stringify(listStocksBody),
                /"(hpp|packaging_cost|estimated_hpp|product_code|password|email|phone_number)"/i
            );

            const getStockRes = await fetch(
                `${baseUrl}/api/v1/event-daily-stocks/${itemA.daily_stock_id}`,
                { headers: { Cookie: cookie } }
            );
            assert.equal(getStockRes.status, 200, `${label} GET /event-daily-stocks/:id harus 200`);
            const getStockBody = await getStockRes.json();
            assert.equal(getStockBody.data.daily_stock.retail_price, '15000.00');

            const listDelivRes = await fetch(
                `${baseUrl}/api/v1/stock-deliveries?period_id=${periodId}&item_status=RECEIVED&from_date=${dates.today}&to_date=${dates.today}&sort_by=sent_at&sort_order=asc`,
                { headers: { Cookie: cookie } }
            );
            assert.equal(listDelivRes.status, 200, `${label} GET /stock-deliveries harus 200`);
            const listDelivBody = await listDelivRes.json();
            assert.ok(listDelivBody.data.deliveries.length >= 1);
            assert.doesNotMatch(
                JSON.stringify(listDelivBody),
                /"(hpp|retail_price|password|email|phone_number)"/i
            );

            const listDelivCompactRes = await fetch(
                `${baseUrl}/api/v1/stock-deliveries?period_id=${periodId}&include_items=false`,
                { headers: { Cookie: cookie } }
            );
            assert.equal(listDelivCompactRes.status, 200);
            const listDelivCompactBody = await listDelivCompactRes.json();
            assert.ok(listDelivCompactBody.data.deliveries.length >= 1);
            assert.equal('items' in listDelivCompactBody.data.deliveries[0], false);
            assert.ok(listDelivCompactBody.data.deliveries[0].item_counts.total >= 1);

            const getItemRes = await fetch(
                `${baseUrl}/api/v1/stock-delivery-items/${itemA.id}`,
                { headers: { Cookie: cookie } }
            );
            assert.equal(getItemRes.status, 200, `${label} GET /stock-delivery-items/:id harus 200`);
            const getItemBody = await getItemRes.json();
            assert.doesNotMatch(
                JSON.stringify(getItemBody),
                /"(hpp|retail_price|password|email|phone_number)"/i
            );
        }

        // SPG dilarang melaporkan selisih pada item tanggal historis (< today WIB) -> 403
        const dispYestRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `spg-hist-discrep-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.yesterday,
                sent_at: `${dates.yesterday}T08:00:00+07:00`,
                items: [{ product_id: prodA, quantity: 3 }],
            }),
        });
        assert.equal(dispYestRes.status, 201);
        const yestItem = (await dispYestRes.json()).data.delivery.items[0];

        const spgHistDiscrep = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${yestItem.id}/report-discrepancy`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: yestItem.version,
                    reported_quantity: 2,
                    review_note: 'Coba lapor tanggal kemarin',
                }),
            }
        );
        assert.equal(spgHistDiscrep.status, 403);

        // 7c. Reschedule validation & edge cases: RECEIVED -> 409, same date/out-of-period -> 400, NEEDS_REVIEW -> 200
        const reschedReceived = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${itemA.id}/reschedule`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: confirmedA.version,
                    target_date: dates.tomorrow,
                    reason: 'Tidak boleh',
                }),
            }
        );
        assert.equal(reschedReceived.status, 409);

        const dispRevReschedRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `flow-rev-resched-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.today,
                items: [{ product_id: prodB, quantity: 4 }],
            }),
        });
        assert.equal(dispRevReschedRes.status, 201);
        const revReschedItem = (await dispRevReschedRes.json()).data.delivery.items[0];

        const repRevResched = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${revReschedItem.id}/report-discrepancy`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: revReschedItem.version,
                    reported_quantity: 2,
                    review_note: 'Alihkan ke besok',
                }),
            }
        );
        assert.equal(repRevResched.status, 200);
        const needsRevItem = (await repRevResched.json()).data.delivery_item;

        const sameDateResched = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${needsRevItem.id}/reschedule`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: needsRevItem.version,
                    target_date: dates.today,
                    reason: 'Tanggal sama',
                }),
            }
        );
        assert.equal(sameDateResched.status, 400);

        const oobResched = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${needsRevItem.id}/reschedule`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: needsRevItem.version,
                    target_date: dates.d_minus_2,
                    reason: 'Luar periode',
                }),
            }
        );
        assert.equal(oobResched.status, 400);

        const okNeedsRevResched = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${needsRevItem.id}/reschedule`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: needsRevItem.version,
                    target_date: dates.tomorrow,
                    reason: 'Pindah item NEEDS_REVIEW ke besok',
                }),
            }
        );
        assert.equal(okNeedsRevResched.status, 200);

        // 8. Integrasi Range Mutation Guard Slice 10: cabut penugasan SPG dulu agar mengecilkan periode benar-benar menguji event_daily_stocks -> 409!
        const revokeFlowAssign = await fetch(
            `${baseUrl}/api/v1/event-assignments/${flowAssignId}/revoke`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ version: 1 }),
            }
        );
        assert.equal(revokeFlowAssign.status, 200);

        const { rows: [pRow] } = await pool.query(
            'SELECT version FROM public.event_periods WHERE id = $1',
            [periodId]
        );
        const shrinkPeriod = await fetch(`${baseUrl}/api/v1/event-periods/${periodId}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                ends_at: dates.yesterday,
                version: Number(pRow.version),
            }),
        });
        assert.equal(shrinkPeriod.status, 409);
        const shrinkPeriodBody = await shrinkPeriod.json();
        assert.match(shrinkPeriodBody.message, /alokasi stok harian/i);
    });

    it('Konfirmasi penerimaan historis pasca-event: khusus SUPERADMIN, wajib confirmation_reason, & tidak mengarang received_at', async () => {
        const dates = await getWibDates();
        const owner = await createTestUser({ suffix: 'hist_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const catId = await createTestCategory('hist');
        const prodId = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'hist' });

        // Periode sudah berakhir (d_minus_3 s/d d_minus_2)
        const { periodId } = await createTestEventAndPeriod({
            suffix: 'hist',
            startsAt: `${dates.d_minus_3}T00:00:00+07:00`,
            endsAt: `${dates.d_minus_2}T23:59:59+07:00`,
            location: 'Booth Lama',
        });

        const dispRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `hist-disp-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.d_minus_2,
                sent_at: `${dates.d_minus_2}T07:00:00+07:00`,
                items: [{ product_id: prodId, quantity: 20 }],
            }),
        });
        assert.equal(dispRes.status, 201);
        const item = (await dispRes.json()).data.delivery.items[0];

        // Tanpa confirmation_reason -> 400
        const missingReason = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${item.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ version: item.version }),
            }
        );
        assert.equal(missingReason.status, 400);

        // received_at di luar tanggal target -> 400
        const wrongDate = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${item.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: item.version,
                    received_at: `${dates.d_minus_3}T09:00:00+07:00`,
                    confirmation_reason: 'Salah tanggal',
                }),
            }
        );
        assert.equal(wrongDate.status, 400);

        // Valid historical confirm TANPA received_at -> received_on = stock_date dan received_at = null (tidak dikarang!)
        const confirmHist = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${item.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: item.version,
                    confirmation_reason: 'SPG lupa konfirmasi saat event selesai',
                }),
            }
        );
        assert.equal(confirmHist.status, 200);
        const confirmed = (await confirmHist.json()).data.delivery_item;
        assert.equal(confirmed.status, 'RECEIVED');
        assert.equal(confirmed.received_on, dates.d_minus_2);
        assert.equal(confirmed.received_at, null);
        assert.equal(confirmed.daily_stock.real_time_stock, 20);

        // Konfirmasi dengan received_at eksplisit pada d_minus_2 memblokir penyempitan periode intra-hari yang memotong received_at tersebut
        const dispIntraRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `hist-intra-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.d_minus_2,
                sent_at: `${dates.d_minus_2}T07:30:00+07:00`,
                items: [{ product_id: prodId, quantity: 5 }],
            }),
        });
        assert.equal(dispIntraRes.status, 201);
        const intraItem = (await dispIntraRes.json()).data.delivery.items[0];

        const confirmIntra = await fetch(
            `${baseUrl}/api/v1/stock-delivery-items/${intraItem.id}/confirm`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    version: intraItem.version,
                    received_at: `${dates.d_minus_2}T10:00:00+07:00`,
                    confirmation_reason: 'Konfirmasi jam aktual',
                }),
            }
        );
        assert.equal(confirmIntra.status, 200);

        const intraShrink = await fetch(`${baseUrl}/api/v1/event-periods/${periodId}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                starts_at: `${dates.d_minus_2}T12:00:00+07:00`,
                version: 1,
            }),
        });
        assert.equal(intraShrink.status, 409);
        assert.match((await intraShrink.json()).message, /penerimaan pengiriman stok/i);
    });

    it('Dispatch guards (event nonaktif & future sent_at) serta re-otorisasi Idempotency replay (401 sesi dicabut & 403 turun role)', async () => {
        const dates = await getWibDates();
        const owner1 = await createTestUser({ suffix: 'idemp_owner1', role: 'SUPERADMIN' });
        const owner2 = await createTestUser({ suffix: 'idemp_owner2', role: 'SUPERADMIN' });
        const owner1Session = await insertActiveSession(owner1.id);
        let owner2Session = await insertActiveSession(owner2.id);

        const catId = await createTestCategory('idemp');
        const prodId = await createTestProduct({ categoryId: catId, actorId: owner1.id, suffix: 'idemp' });

        const inactiveEv = await createTestEventAndPeriod({
            suffix: 'inactive_ev',
            isActive: false,
            startsAt: `${dates.yesterday}T00:00:00+07:00`,
            endsAt: `${dates.tomorrow}T00:00:00+07:00`,
            location: 'Booth Off',
        });

        const inactiveRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: owner1Session.cookieHeader,
                'Idempotency-Key': `inact-ev-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: inactiveEv.periodId,
                target_date: dates.today,
                items: [{ product_id: prodId, quantity: 5 }],
            }),
        });
        assert.equal(inactiveRes.status, 400);

        const activeEv = await createTestEventAndPeriod({
            suffix: 'active_ev',
            isActive: true,
            startsAt: `${dates.yesterday}T00:00:00+07:00`,
            endsAt: `${dates.tomorrow}T00:00:00+07:00`,
            location: 'Booth On',
        });

        const futureSentAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
        const futureRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: owner1Session.cookieHeader,
                'Idempotency-Key': `fut-sent-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: activeEv.periodId,
                target_date: dates.today,
                sent_at: futureSentAt,
                items: [{ product_id: prodId, quantity: 5 }],
            }),
        });
        assert.equal(futureRes.status, 400);

        const replayKey = `reauth-disp-${Date.now()}`;
        const replayBody = {
            period_id: activeEv.periodId,
            target_date: dates.today,
            items: [{ product_id: prodId, quantity: 8 }],
        };
        const firstRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: owner2Session.cookieHeader,
                'Idempotency-Key': replayKey,
            },
            body: JSON.stringify(replayBody),
        });
        assert.equal(firstRes.status, 201);

        // Cabut sesi owner2 -> replay ditolak 401
        await pool.query('UPDATE public.user_sessions SET revoked_at = now() WHERE id = $1', [
            owner2Session.sessionId,
        ]);
        const revokedReplay = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: owner2Session.cookieHeader,
                'Idempotency-Key': replayKey,
            },
            body: JSON.stringify(replayBody),
        });
        assert.equal(revokedReplay.status, 401);

        // Sesi baru, tapi role owner2 diturunkan ke ADMIN -> replay ditolak 403
        owner2Session = await insertActiveSession(owner2.id);
        await pool.query("UPDATE public.users SET role = 'ADMIN' WHERE id = $1", [owner2.id]);
        const demotedReplay = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: owner2Session.cookieHeader,
                'Idempotency-Key': replayKey,
            },
            body: JSON.stringify(replayBody),
        });
        assert.equal(demotedReplay.status, 403);
    });

    it('Concurrency & Race Tests (PG pg_blocking_pids): (1) double confirm paralel 1x increment, (2) confirm vs cancel, (3a/3b) dispatch vs period shrink dua arah', async () => {
        const dates = await getWibDates();
        const owner = await createTestUser({ suffix: 'race_owner', role: 'SUPERADMIN' });
        const spg = await createTestUser({ suffix: 'race_spg', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);
        const spgSession = await insertActiveSession(spg.id);

        const catId = await createTestCategory('race');
        const prodA = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'race_a' });
        const prodB = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'race_b' });
        const prodC = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'race_c' });

        const { eventId, periodId } = await createTestEventAndPeriod({
            suffix: 'race',
            startsAt: `${dates.yesterday}T00:00:00+07:00`,
            endsAt: `${dates.d_plus_2}T23:59:59+07:00`,
            location: 'Booth Race',
        });
        const { eventId: shrinkEventId, periodId: shrinkPeriodId } =
            await createTestEventAndPeriod({
                suffix: 'race_shrink',
                startsAt: `${dates.yesterday}T00:00:00+07:00`,
                endsAt: `${dates.d_plus_2}T23:59:59+07:00`,
                location: 'Booth Shrink Race',
            });
        await assignSpgToPeriod({
            periodId,
            spgId: spg.id,
            assignedBy: owner.id,
        });

        // Buat 1 delivery awal dengan 3 item pending di dates.today
        const initDispRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `race-init-${Date.now()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: dates.today,
                items: [
                    { product_id: prodA, quantity: 15 },
                    { product_id: prodB, quantity: 9 },
                    { product_id: prodC, quantity: 7 },
                ],
            }),
        });
        assert.equal(initDispRes.status, 201);
        const initDeliv = (await initDispRes.json()).data.delivery;
        const raceItemA = initDeliv.items.find((i) => i.product_id === prodA);
        const raceItemB = initDeliv.items.find((i) => i.product_id === prodB);
        const raceItemC = initDeliv.items.find((i) => i.product_id === prodC);

        async function runTwoWayRace({ triggerMatcher, runPair, assertPair }) {
            const raceAppName = `ak_bakery_stk_race_${Date.now()}_${randomUUID().slice(0, 6)}`;
            const racePool = createRacePool(raceAppName);
            const abortController = new AbortController();
            const requests = [];
            let raceServer;

            const firstHeld = createDeferred();
            const releaseFirst = createDeferred();
            let holdUsed = false;

            const racePoolWrapper = {
                query: (text, params) => racePool.query(text, params),
                pool: {
                    connect: async () => {
                        const realClient = await racePool.connect();
                        let heldThisClient = false;
                        return {
                            query: async (sql, params) => {
                                const result = await realClient.query(sql, params);
                                if (!holdUsed && typeof sql === 'string' && triggerMatcher(sql)) {
                                    holdUsed = true;
                                    heldThisClient = true;
                                    firstHeld.resolve();
                                    await waitWithTimeout(releaseFirst.promise, 4000, 'releaseFirst');
                                }
                                return result;
                            },
                            release: (err) => {
                                if (heldThisClient) {
                                    releaseFirst.resolve();
                                }
                                realClient.release(err);
                            },
                        };
                    },
                },
            };

            const raceApp = app.createApp({ db: racePoolWrapper });
            await raceApp.init();

            try {
                raceServer = http.createServer(raceApp);
                await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
                const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;
                unconfirmedRaceUsers.set(owner.id, new Error(`Race ${raceAppName} belum selesai`));
                unconfirmedRaceUsers.set(spg.id, new Error(`Race ${raceAppName} belum selesai`));
                unconfirmedRaceCategories.add(catId);
                unconfirmedRaceProducts.add(prodA);
                unconfirmedRaceProducts.add(prodB);
                unconfirmedRaceProducts.add(prodC);
                unconfirmedRaceEvents.add(eventId);
                unconfirmedRaceEvents.add(shrinkEventId);
                unconfirmedRacePeriods.add(periodId);
                unconfirmedRacePeriods.add(shrinkPeriodId);
                for (const aId of createdAssignmentIds) {
                    unconfirmedRaceAssignments.add(aId);
                }

                const [res1, res2] = await runPair({
                    raceBaseUrl,
                    abortController,
                    requests,
                    firstHeld,
                    releaseFirst,
                    raceAppName,
                });
                await assertPair(res1, res2);
            } finally {
                releaseFirst.resolve();
                await Promise.allSettled(requests);
                await closeServer(raceServer);

                let dbConfirmed = false;
                const endPromise = racePool.end();
                endPromise.catch(() => {});
                try {
                    await waitWithTimeout(endPromise, 3000, 'racePool.end()');
                    dbConfirmed = true;
                } catch {
                    abortController.abort();
                    await confirmTerminateRaceBackends(raceAppName);
                    await waitWithTimeout(endPromise, 3000, 'racePool.end() setelah terminasi');
                    dbConfirmed = true;
                } finally {
                    if (dbConfirmed) {
                        unconfirmedRaceUsers.delete(owner.id);
                        unconfirmedRaceUsers.delete(spg.id);
                        unconfirmedRaceCategories.delete(catId);
                        unconfirmedRaceProducts.delete(prodA);
                        unconfirmedRaceProducts.delete(prodB);
                        unconfirmedRaceProducts.delete(prodC);
                        unconfirmedRaceEvents.delete(eventId);
                        unconfirmedRaceEvents.delete(shrinkEventId);
                        unconfirmedRacePeriods.delete(periodId);
                        unconfirmedRacePeriods.delete(shrinkPeriodId);
                        unconfirmedRaceAssignments.clear();
                    }
                }
            }
        }

        // Race 1 (wajib): 2 konfirmasi paralel pada item A (SPG vs SUPERADMIN) -> PG block -> 1x 200 & 1x 409, real_time_stock += 15 tepat 1x
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_daily_stocks') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqSpg = fetch(`${raceBaseUrl}/api/v1/stock-delivery-items/${raceItemA.id}/confirm`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: spgSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1 }),
                });
                requests.push(reqSpg);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqSpg FOR UPDATE event_daily_stocks');

                const reqOwner = fetch(`${raceBaseUrl}/api/v1/stock-delivery-items/${raceItemA.id}/confirm`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1 }),
                });
                requests.push(reqOwner);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqSpg, reqOwner]);
            },
            assertPair: async (res1, res2) => {
                assert.deepEqual([res1.status, res2.status].sort(), [200, 409]);
                const { rows: [dsRow] } = await pool.query(
                    'SELECT initial_stock, real_time_stock FROM public.event_daily_stocks WHERE id = $1',
                    [raceItemA.daily_stock_id]
                );
                assert.equal(Number(dsRow.initial_stock), 15);
                assert.equal(Number(dsRow.real_time_stock), 15);

                const { rows: [histRow] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.stock_history
                     WHERE delivery_item_id = $1 AND action = 'DELIVERY_RECEIVE'`,
                    [raceItemA.id]
                );
                assert.equal(histRow.cnt, 1);
            },
        });

        // Race 2: confirm vs cancel paralel pada item B -> PG block -> 1x 200 & 1x 409, saldo konsisten
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_daily_stocks') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqConfirm = fetch(`${raceBaseUrl}/api/v1/stock-delivery-items/${raceItemB.id}/confirm`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: spgSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1 }),
                });
                requests.push(reqConfirm);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqConfirm FOR UPDATE event_daily_stocks');

                const reqCancel = fetch(`${raceBaseUrl}/api/v1/stock-delivery-items/${raceItemB.id}/cancel`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1, cancel_reason: 'Batal bersamaan' }),
                });
                requests.push(reqCancel);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqConfirm, reqCancel]);
            },
            assertPair: async (resConfirm, resCancel) => {
                assert.deepEqual([resConfirm.status, resCancel.status].sort(), [200, 409]);
                const { rows: [dsRow] } = await pool.query(
                    'SELECT initial_stock, real_time_stock FROM public.event_daily_stocks WHERE id = $1',
                    [raceItemB.daily_stock_id]
                );
                if (resConfirm.status === 200) {
                    assert.equal(Number(dsRow.initial_stock), 9);
                    assert.equal(Number(dsRow.real_time_stock), 9);
                } else {
                    assert.equal(Number(dsRow.initial_stock), 0);
                    assert.equal(Number(dsRow.real_time_stock), 0);
                }
            },
        });

        // Race 2b (Race 4): reschedule (today -> tomorrow) vs confirm paralel pada item C -> PG block -> 200 vs 409 (TOCTOU daily_stock_id / version)
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_daily_stocks') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqResched = fetch(`${raceBaseUrl}/api/v1/stock-delivery-items/${raceItemC.id}/reschedule`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        version: 1,
                        target_date: dates.tomorrow,
                        reason: 'Pindah jadwal saat SPG hendak konfirmasi',
                    }),
                });
                requests.push(reqResched);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqResched FOR UPDATE event_daily_stocks');

                const reqConfirm = fetch(`${raceBaseUrl}/api/v1/stock-delivery-items/${raceItemC.id}/confirm`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: spgSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1 }),
                });
                requests.push(reqConfirm);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqResched, reqConfirm]);
            },
            assertPair: async (resResched, resConfirm) => {
                assert.equal(resResched.status, 200);
                assert.equal(resConfirm.status, 409);

                const { rows: [originDs] } = await pool.query(
                    'SELECT initial_stock, real_time_stock FROM public.event_daily_stocks WHERE id = $1',
                    [raceItemC.daily_stock_id]
                );
                assert.equal(Number(originDs.initial_stock), 0);
                assert.equal(Number(originDs.real_time_stock), 0);

                const { rows: [destDs] } = await pool.query(
                    `SELECT initial_stock, real_time_stock
                     FROM public.event_daily_stocks
                     WHERE period_id = $1 AND product_id = $2 AND stock_date = $3::date`,
                    [periodId, prodC, dates.tomorrow]
                );
                assert.equal(Number(destDs.initial_stock), 7);
                assert.equal(Number(destDs.real_time_stock), 0);
            },
        });

        // Race 3a & 3b memakai periode bersih shrinkPeriodId (tanpa penugasan SPG & tanpa stok awal) agar kausalitas 409 diuji murni
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqPatch = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkPeriodId}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: dates.tomorrow,
                        version: 1,
                    }),
                });
                requests.push(reqPatch);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqPatch FOR UPDATE event_periods');

                const reqDispatch = fetch(`${raceBaseUrl}/api/v1/stock-deliveries`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-3a-${Date.now()}`,
                    },
                    body: JSON.stringify({
                        period_id: shrinkPeriodId,
                        target_date: dates.d_plus_2,
                        items: [{ product_id: prodA, quantity: 4 }],
                    }),
                });
                requests.push(reqDispatch);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqPatch, reqDispatch]);
            },
            assertPair: async (resPatch, resDispatch) => {
                assert.equal(resPatch.status, 200);
                assert.equal(resDispatch.status, 400);
            },
        });

        const { rows: [preShrinkStockCheck] } = await pool.query(
            `SELECT count(*)::int AS cnt
             FROM public.event_daily_stocks
             WHERE period_id = $1 AND stock_date >= $2::date`,
            [shrinkPeriodId, dates.tomorrow]
        );
        assert.equal(preShrinkStockCheck.cnt, 0);

        // Race 3b: POST /stock-deliveries (FOR SHARE on event_periods) di dates.tomorrow vs PATCH shrink memotong dates.tomorrow (FOR UPDATE) -> 201 vs 409
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') &&
                sql.includes('FOR SHARE') &&
                sql.includes('period_start_wib_date'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqDispatch = fetch(`${raceBaseUrl}/api/v1/stock-deliveries`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-3b-${Date.now()}`,
                    },
                    body: JSON.stringify({
                        period_id: shrinkPeriodId,
                        target_date: dates.tomorrow,
                        items: [{ product_id: prodA, quantity: 5 }],
                    }),
                });
                requests.push(reqDispatch);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqDispatch FOR SHARE event_periods');

                const reqPatch = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkPeriodId}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: dates.today,
                        version: 2,
                    }),
                });
                requests.push(reqPatch);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqDispatch, reqPatch]);
            },
            assertPair: async (resDispatch, resPatch) => {
                assert.equal(resDispatch.status, 201);
                assert.equal(resPatch.status, 409);
                const patchBody = await resPatch.json();
                assert.match(patchBody.message, /alokasi stok harian/i);
            },
        });
    });
});
