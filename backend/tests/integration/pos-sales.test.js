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
const TEST_PREFIX = `test_pos_${Date.now()}`;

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
    throw new Error(`Timeout (${timeoutMs}ms) menunggu backend race terblokir di PostgreSQL`);
}

function assertNoFinancialLeakForSpg(sale) {
    assert.equal('total_hpp' in sale, false);
    assert.equal('gross_margin' in sale, false);
    for (const item of sale.items || []) {
        assert.equal('unit_hpp' in item, false);
        assert.equal('hpp_total' in item, false);
        assert.equal('product_price_history_id' in item, false);
        assert.equal('hpp_basis' in item, false);
    }
}

describe('Integration: Slice 12 (POS Event Sales & Atomic Stock Deduction)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;

    const createdUserIds = new Set();
    const createdCategoryIds = new Set();
    const createdProductIds = new Set();
    const createdChannelIds = new Set();
    const createdEventIds = new Set();
    const createdPeriodIds = new Set();
    const createdAssignmentIds = new Set();

    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceCategories = new Set();
    const unconfirmedRaceProducts = new Set();
    const unconfirmedRaceChannels = new Set();
    const unconfirmedRaceEvents = new Set();
    const unconfirmedRacePeriods = new Set();
    const unconfirmedRaceAssignments = new Set();

    async function getWibTimeAnchor() {
        const { rows: [row] } = await pool.query(
            `SELECT
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date - 1), 'YYYY-MM-DD') AS yesterday,
                to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today,
                to_char(((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date + 1), 'YYYY-MM-DD') AS tomorrow,
                (date_trunc('day', statement_timestamp() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta') AS wib_midnight,
                ((date_trunc('day', statement_timestamp() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta') + interval '1 day') AS next_wib_midnight,
                statement_timestamp() AS pg_now`
        );
        return row;
    }

    async function createTestUser({ suffix, role = 'SUPERADMIN', isActive = true }) {
        const id = randomUUID();
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${username}@example.test`;

        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address,
                role, is_active, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false)`,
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

    async function createTestChannel({ suffix, channelKind = 'EVENT', isActive = true }) {
        const id = randomUUID();
        await pool.query(
            `INSERT INTO public.sales_channels (id, name, channel_kind, is_active)
             VALUES ($1, $2, $3, $4)`,
            [id, `${TEST_PREFIX}_ch_${suffix}`, channelKind, isActive]
        );
        createdChannelIds.add(id);
        return id;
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
        retailPrice = '15000.00',
        hpp = '8000.00',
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
                 VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6, $7)`,
                [id, categoryId, `${TEST_PREFIX}_prod_${suffix}`, retailPrice, hpp, isActive, canSellIndividually]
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
        startsAtSql = "now() - interval '2 hours'",
        endsAtSql = "now() + interval '6 hours'",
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

    async function dispatchAndConfirmStock({
        ownerCookie,
        periodId,
        targetDate,
        items,
        receivedAt = null,
        confirmationReason = null,
        base = baseUrl,
    }) {
        const dispatchRes = await fetch(`${base}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerCookie,
                'Idempotency-Key': `disp-${randomUUID()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: targetDate,
                items,
            }),
        });
        assert.equal(dispatchRes.status, 201);
        const dispatchBody = await dispatchRes.json();

        for (const item of dispatchBody.data.delivery.items) {
            const confirmRes = await fetch(`${base}/api/v1/stock-delivery-items/${item.id}/confirm`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerCookie,
                },
                body: JSON.stringify({
                    version: item.version,
                    received_at: receivedAt,
                    confirmation_reason: confirmationReason,
                }),
            });
            assert.equal(confirmRes.status, 200);
        }

        return dispatchBody.data.delivery;
    }

    async function cleanupFixtures({
        userIds,
        categoryIds,
        productIds,
        channelIds,
        eventIds,
        periodIds,
        assignmentIds,
    }) {
        if (periodIds.length > 0 || productIds.length > 0 || userIds.length > 0 || channelIds.length > 0) {
            await pool.query(
                `DELETE FROM public.stock_history
                 WHERE actor_id = ANY($1::uuid[])
                    OR daily_stock_id IN (
                        SELECT id FROM public.event_daily_stocks
                        WHERE period_id = ANY($2::uuid[]) OR product_id = ANY($3::uuid[])
                    )
                    OR sale_id IN (
                        SELECT id FROM public.sales
                        WHERE created_by = ANY($1::uuid[])
                           OR period_id = ANY($2::uuid[])
                           OR channel_id = ANY($4::uuid[])
                    )`,
                [userIds, periodIds, productIds, channelIds]
            );
            await pool.query(
                `DELETE FROM public.sale_item_components
                 WHERE product_id = ANY($3::uuid[])
                    OR sale_item_id IN (
                        SELECT si.id
                        FROM public.sale_items si
                        JOIN public.sales s ON s.id = si.sale_id
                        WHERE s.created_by = ANY($1::uuid[])
                           OR s.period_id = ANY($2::uuid[])
                           OR s.channel_id = ANY($4::uuid[])
                    )`,
                [userIds, periodIds, productIds, channelIds]
            );
            await pool.query(
                `DELETE FROM public.sale_items
                 WHERE product_id = ANY($3::uuid[])
                    OR sale_id IN (
                        SELECT id FROM public.sales
                        WHERE created_by = ANY($1::uuid[])
                           OR period_id = ANY($2::uuid[])
                           OR channel_id = ANY($4::uuid[])
                    )`,
                [userIds, periodIds, productIds, channelIds]
            );
            await pool.query(
                `DELETE FROM public.sales
                 WHERE created_by = ANY($1::uuid[])
                    OR voided_by = ANY($1::uuid[])
                    OR period_id = ANY($2::uuid[])
                    OR channel_id = ANY($3::uuid[])`,
                [userIds, periodIds, channelIds]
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

        if (assignmentIds.length > 0 || periodIds.length > 0 || userIds.length > 0) {
            await pool.query(
                `DELETE FROM public.event_assignments
                 WHERE id = ANY($1::uuid[]) OR period_id = ANY($2::uuid[]) OR user_id = ANY($3::uuid[])`,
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
            await pool.query(`DELETE FROM public.events WHERE id = ANY($1::uuid[])`, [eventIds]);
        }

        if (channelIds.length > 0) {
            await pool.query(`DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])`, [channelIds]);
        }

        if (productIds.length > 0) {
            await pool.query(
                `DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])`,
                [productIds]
            );
            await pool.query(`DELETE FROM public.products WHERE id = ANY($1::uuid[])`, [productIds]);
        }

        if (categoryIds.length > 0) {
            await pool.query(
                `DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])`,
                [categoryIds]
            );
        }

        if (userIds.length > 0) {
            const scopes = userIds.map((id) => `user:${id}`);
            await pool.query(
                `DELETE FROM public.audit_logs
                 WHERE actor_id = ANY($1::uuid[])
                    OR (entity_type = 'USER' AND entity_id = ANY($1::uuid[]))`,
                [userIds]
            );
            await pool.query(
                `DELETE FROM public.idempotency_records WHERE actor_scope = ANY($1::text[])`,
                [scopes]
            );
            await pool.query(`DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])`, [
                userIds,
            ]);
            await pool.query(`DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [userIds]);
        }
    }

    before(async () => {
        dummyHash = await hashPassword('PosSecret123!');
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
    });

    afterEach(async () => {
        const userIds = Array.from(createdUserIds).filter((id) => !unconfirmedRaceUsers.has(id));
        const categoryIds = Array.from(createdCategoryIds).filter((id) => !unconfirmedRaceCategories.has(id));
        const productIds = Array.from(createdProductIds).filter((id) => !unconfirmedRaceProducts.has(id));
        const channelIds = Array.from(createdChannelIds).filter((id) => !unconfirmedRaceChannels.has(id));
        const eventIds = Array.from(createdEventIds).filter((id) => !unconfirmedRaceEvents.has(id));
        const periodIds = Array.from(createdPeriodIds).filter((id) => !unconfirmedRacePeriods.has(id));
        const assignmentIds = Array.from(createdAssignmentIds).filter(
            (id) => !unconfirmedRaceAssignments.has(id)
        );

        await cleanupFixtures({
            userIds,
            categoryIds,
            productIds,
            channelIds,
            eventIds,
            periodIds,
            assignmentIds,
        });

        for (const id of userIds) createdUserIds.delete(id);
        for (const id of categoryIds) createdCategoryIds.delete(id);
        for (const id of productIds) createdProductIds.delete(id);
        for (const id of channelIds) createdChannelIds.delete(id);
        for (const id of eventIds) createdEventIds.delete(id);
        for (const id of periodIds) createdPeriodIds.delete(id);
        for (const id of assignmentIds) createdAssignmentIds.delete(id);
    });

    after(async () => {
        if (closeServerFn) {
            await closeServerFn();
        }
        await pool.end();
    });

    it('menegakkan auth/RBAC D2 & D6, Cache-Control no-store, validasi tampering payload, serta channel/product guards', async () => {
        const anchor = await getWibTimeAnchor();
        const owner = await createTestUser({ suffix: 'owner1', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'admin1', role: 'ADMIN' });
        const spgAssigned = await createTestUser({ suffix: 'spg_a', role: 'SPG' });
        const spgUnassigned = await createTestUser({ suffix: 'spg_u', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgAssignedSession = await insertActiveSession(spgAssigned.id);
        const spgUnassignedSession = await insertActiveSession(spgUnassigned.id);

        const eventChannel1 = await createTestChannel({ suffix: 'ev1', channelKind: 'EVENT' });
        const directChannel = await createTestChannel({ suffix: 'dir1', channelKind: 'DIRECT' });
        const inactiveEventChannel = await createTestChannel({
            suffix: 'evinact',
            channelKind: 'EVENT',
            isActive: false,
        });

        const catId = await createTestCategory('c1');
        const prodActive = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'act' });
        const prodInactive = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'inact',
            isActive: false,
        });
        const prodComponent = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'comp',
            canSellIndividually: false,
        });

        const { periodId } = await createTestEventAndPeriod({
            suffix: 'p1',
            startsAt: new Date(anchor.pg_now.getTime() - 2 * 3600 * 1000).toISOString(),
            endsAt: new Date(anchor.pg_now.getTime() + 6 * 3600 * 1000).toISOString(),
        });
        const { periodId: otherPeriodId } = await createTestEventAndPeriod({
            suffix: 'p2',
            startsAt: new Date(anchor.pg_now.getTime() - 2 * 3600 * 1000).toISOString(),
            endsAt: new Date(anchor.pg_now.getTime() + 6 * 3600 * 1000).toISOString(),
        });

        await assignSpgToPeriod({ periodId, spgId: spgAssigned.id, assignedBy: owner.id });

        // 401 tanpa cookie
        const unauthRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                'Idempotency-Key': 'auth-401',
            },
            body: JSON.stringify({}),
        });
        assert.equal(unauthRes.status, 401);
        assert.match(unauthRes.headers.get('cache-control') || '', /no-store/i);

        // ADMIN pre-validation 403 bahkan dengan payload invalid/tampering
        const adminRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({ snackbox_id: prodActive, unit_price: 100 }),
        });
        assert.equal(adminRes.status, 403);

        // Unassigned SPG 403
        const unassignedRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgUnassignedSession.cookieHeader,
                'Idempotency-Key': 'unassigned-403',
            },
            body: JSON.stringify({ payment_method: 'TUNAI', items: [{ product_id: prodActive, quantity: 1 }] }),
        });
        assert.equal(unassignedRes.status, 403);

        // Assigned SPG sending another period_id 403
        const wrongPeriodRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgAssignedSession.cookieHeader,
                'Idempotency-Key': 'wrong-period-403',
            },
            body: JSON.stringify({
                period_id: otherPeriodId,
                payment_method: 'TUNAI',
                items: [{ product_id: prodActive, quantity: 1 }],
            }),
        });
        assert.equal(wrongPeriodRes.status, 403);

        // SUPERADMIN on /my-history -> 403
        const ownerHistoryRes = await fetch(`${baseUrl}/api/v1/sales/pos/my-history`, {
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
        });
        assert.equal(ownerHistoryRes.status, 403);

        // Tampering payload rejection -> 400
        for (const tampered of [
            { snackbox_id: prodActive },
            { unit_price: 1000 },
            { unit_hpp: 500 },
            { total_amount: 1000 },
            { transaction_date: anchor.today },
            { transaction_at: anchor.pg_now.toISOString() },
            { entry_mode: 'OWNER_MANUAL' },
            { status: 'VOID' },
            { created_by: owner.id },
        ]) {
            const badRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgAssignedSession.cookieHeader,
                    'Idempotency-Key': `tamp-${Object.keys(tampered)[0]}`,
                },
                body: JSON.stringify({
                    payment_method: 'TUNAI',
                    items: [{ product_id: prodActive, quantity: 1 }],
                    ...tampered,
                }),
            });
            assert.equal(badRes.status, 400);
        }

        // Inactive product & non-sell-individually -> 400
        const inactProdRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgAssignedSession.cookieHeader,
                'Idempotency-Key': 'prod-inact',
            },
            body: JSON.stringify({
                channel_id: eventChannel1,
                payment_method: 'TUNAI',
                items: [{ product_id: prodInactive, quantity: 1 }],
            }),
        });
        assert.equal(inactProdRes.status, 400);

        const compProdRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgAssignedSession.cookieHeader,
                'Idempotency-Key': 'prod-comp',
            },
            body: JSON.stringify({
                channel_id: eventChannel1,
                payment_method: 'TUNAI',
                items: [{ product_id: prodComponent, quantity: 1 }],
            }),
        });
        assert.equal(compProdRes.status, 400);

        // Non-EVENT channel & inactive EVENT channel -> 400
        for (const chId of [directChannel, inactiveEventChannel]) {
            const badChRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgAssignedSession.cookieHeader,
                    'Idempotency-Key': `ch-${chId}`,
                },
                body: JSON.stringify({
                    channel_id: chId,
                    payment_method: 'TUNAI',
                    items: [{ product_id: prodActive, quantity: 1 }],
                }),
            });
            assert.equal(badChRes.status, 400);
        }

        // Ambiguous EVENT channel when 2 active EVENT channels exist & channel_id omitted -> 400
        await createTestChannel({ suffix: 'ev2', channelKind: 'EVENT' });
        const ambigRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgAssignedSession.cookieHeader,
                'Idempotency-Key': 'ch-ambig',
            },
            body: JSON.stringify({
                payment_method: 'TUNAI',
                items: [{ product_id: prodActive, quantity: 1 }],
            }),
        });
        assert.equal(ambigRes.status, 400);
    });

    it('memproses POS happy-path (SPG & SUPERADMIN), snapshot harga, stok & rollback atomik, audit bebas PII, serta guard sales_channels Slice 9', async () => {
        const anchor = await getWibTimeAnchor();
        const owner = await createTestUser({ suffix: 'owner2', role: 'SUPERADMIN' });
        const spg = await createTestUser({ suffix: 'spg2', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);
        const spgSession = await insertActiveSession(spg.id);

        const eventChannel = await createTestChannel({ suffix: 'ev_main', channelKind: 'EVENT' });
        const catId = await createTestCategory('c2');
        const prodA = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'a',
            retailPrice: '15000.00',
            hpp: '8000.00',
        });
        const prodB = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'b',
            retailPrice: '20000.00',
            hpp: '11000.00',
        });

        const { periodId } = await createTestEventAndPeriod({
            suffix: 'active',
            startsAt: new Date(anchor.pg_now.getTime() - 2 * 3600 * 1000).toISOString(),
            endsAt: new Date(anchor.pg_now.getTime() + 6 * 3600 * 1000).toISOString(),
        });
        const { periodId: endedPeriodId } = await createTestEventAndPeriod({
            suffix: 'ended',
            startsAt: new Date(anchor.pg_now.getTime() - 10 * 3600 * 1000).toISOString(),
            endsAt: new Date(anchor.pg_now.getTime() - 1 * 3600 * 1000).toISOString(),
        });
        await assignSpgToPeriod({ periodId, spgId: spg.id, assignedBy: owner.id });

        // Dispatch & confirm: prodA = 5, prodB = 2
        await dispatchAndConfirmStock({
            ownerCookie: ownerSession.cookieHeader,
            periodId,
            targetDate: anchor.today,
            items: [
                { product_id: prodA, quantity: 5 },
                { product_id: prodB, quantity: 2 },
            ],
        });

        // Partial insufficient stock (item 1 valid, item 2 qty=3 > real_time_stock=2) -> 409 atomic rollback + FAILED idempotency!
        const failRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgSession.cookieHeader,
                'Idempotency-Key': 'partial-fail-409',
            },
            body: JSON.stringify({
                channel_id: eventChannel,
                payment_method: 'TUNAI',
                items: [
                    { product_id: prodA, quantity: 2 },
                    { product_id: prodB, quantity: 3 },
                ],
            }),
        });
        assert.equal(failRes.status, 409);

        const { rows: [failedIdemRow] } = await pool.query(
            `SELECT state, response_status
             FROM public.idempotency_records
             WHERE actor_scope = $1 AND action = 'SALE_POS_CREATE' AND key = 'partial-fail-409'`,
            [`user:${spg.id}`]
        );
        assert.equal(failedIdemRow.state, 'FAILED');
        assert.equal(Number(failedIdemRow.response_status), 409);

        const retryFailedRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgSession.cookieHeader,
                'Idempotency-Key': 'partial-fail-409',
            },
            body: JSON.stringify({
                channel_id: eventChannel,
                payment_method: 'TUNAI',
                items: [
                    { product_id: prodA, quantity: 2 },
                    { product_id: prodB, quantity: 3 },
                ],
            }),
        });
        assert.equal(retryFailedRes.status, 409);

        const { rows: rollbackStocks } = await pool.query(
            `SELECT product_id, real_time_stock FROM public.event_daily_stocks
             WHERE period_id = $1 ORDER BY product_id ASC`,
            [periodId]
        );
        const rMap = new Map(rollbackStocks.map((r) => [r.product_id, Number(r.real_time_stock)]));
        assert.equal(rMap.get(prodA), 5);
        assert.equal(rMap.get(prodB), 2);

        // Missing daily stock row -> 409
        const prodNoStock = await createTestProduct({ categoryId: catId, actorId: owner.id, suffix: 'nostock' });
        const noStockRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgSession.cookieHeader,
                'Idempotency-Key': 'nostock-409',
            },
            body: JSON.stringify({
                channel_id: eventChannel,
                payment_method: 'TUNAI',
                items: [{ product_id: prodNoStock, quantity: 1 }],
            }),
        });
        assert.equal(noStockRes.status, 409);

        // SPG POS happy-path (auto-resolve single EVENT channel jika DB uji bersih dari kanal EVENT pra-eksisting)
        const { rows: [preExistingEvCh] } = await pool.query(
            `SELECT count(*)::int AS cnt
             FROM public.sales_channels
             WHERE channel_kind = 'EVENT' AND is_active = true AND id <> $1`,
            [eventChannel]
        );
        const canTestSingleAutoResolve = preExistingEvCh.cnt === 0;

        const spgSaleRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgSession.cookieHeader,
                'Idempotency-Key': 'spg-happy-1',
            },
            body: JSON.stringify({
                ...(canTestSingleAutoResolve ? {} : { channel_id: eventChannel }),
                payment_method: 'QRIS',
                customer_name: 'Rina Pelanggan',
                customer_whatsapp: '+62 812-9999-0000',
                items: [
                    { product_id: prodB, quantity: 1 },
                    { product_id: prodA, quantity: 2 },
                ],
            }),
        });
        assert.equal(spgSaleRes.status, 201);
        const spgSaleBody = await spgSaleRes.json();
        const spgSale = spgSaleBody.data.sale;
        assert.equal(spgSale.entry_mode, 'POS');
        assert.equal(spgSale.timing_basis, 'EXACT');
        assert.equal(spgSale.channel_id, eventChannel);
        assert.equal(spgSale.period_id, periodId);
        assert.equal(spgSale.transaction_date, anchor.today);
        assert.equal(spgSale.total_amount, '50000.00');
        assert.equal(spgSale.customer_name, 'Rina Pelanggan');
        assert.equal(spgSale.customer_whatsapp, '+62 812-9999-0000');
        assertNoFinancialLeakForSpg(spgSale);

        // Check stock_history & audit_logs (no customer PII in audit)
        const { rows: shRows } = await pool.query(
            `SELECT daily_stock_id, sale_id, action, initial_before, initial_after,
                    available_before, available_after, operation_key
             FROM public.stock_history
             WHERE sale_id = $1`,
            [spgSale.id]
        );
        assert.equal(shRows.length, 2);
        for (const sh of shRows) {
            assert.equal(sh.action, 'SALE_POS');
            assert.equal(sh.operation_key, `SALE_POS:${spgSale.id}`);
        }

        const { rows: [auditRow] } = await pool.query(
            `SELECT after_data
             FROM public.audit_logs
             WHERE entity_type = 'SALE' AND entity_id = $1`,
            [spgSale.id]
        );
        assert.equal(auditRow.after_data.customer_name, undefined);
        assert.equal(auditRow.after_data.customer_whatsapp, undefined);
        assert.equal(auditRow.after_data.has_customer_name, true);
        assert.equal(auditRow.after_data.has_customer_whatsapp, true);

        // Update master price of prodA AFTER spgSale -> historical snapshot MUST remain 15000.00, while SUPERADMIN sale sees new price
        const updatePriceRes = await fetch(`${baseUrl}/api/v1/products/${prodA}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                version: 1,
                retail_price: 18000,
                hpp: 9500,
            }),
        });
        assert.equal(updatePriceRes.status, 200);

        // SUPERADMIN ended period -> 400
        const endedRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': 'owner-ended-400',
            },
            body: JSON.stringify({
                period_id: endedPeriodId,
                channel_id: eventChannel,
                payment_method: 'TUNAI',
                items: [{ product_id: prodA, quantity: 1 }],
            }),
        });
        assert.equal(endedRes.status, 400);

        // SUPERADMIN active period -> 201 + new price + HPP & margin exposed
        const ownerSalePayload = {
            period_id: periodId,
            channel_id: eventChannel,
            payment_method: 'TRANSFER',
            items: [{ product_id: prodA, quantity: 1 }],
        };
        const ownerSaleRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': 'owner-happy-1',
            },
            body: JSON.stringify(ownerSalePayload),
        });
        assert.equal(ownerSaleRes.status, 201);
        const ownerSaleBody = await ownerSaleRes.json();
        const ownerSale = ownerSaleBody.data.sale;
        assert.equal(ownerSale.total_amount, '18000.00');
        assert.equal(ownerSale.total_hpp, '9500.00');
        assert.equal(ownerSale.gross_margin, '8500.00');
        assert.equal(ownerSale.items[0].unit_price, '18000.00');
        assert.equal(ownerSale.items[0].unit_hpp, '9500.00');

        // Idempotency replay untuk SUPERADMIN -> 201 + Idempotency-Replayed: true + HPP & margin tetap disertakan & stok tidak terpotong 2x
        const ownerReplayRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': 'owner-happy-1',
            },
            body: JSON.stringify(ownerSalePayload),
        });
        assert.equal(ownerReplayRes.status, 201);
        assert.equal(ownerReplayRes.headers.get('idempotency-replayed'), 'true');
        const ownerReplayBody = await ownerReplayRes.json();
        assert.equal(ownerReplayBody.data.sale.id, ownerSale.id);
        assert.equal(ownerReplayBody.data.sale.total_hpp, '9500.00');
        assert.equal(ownerReplayBody.data.sale.gross_margin, '8500.00');
        assert.equal(ownerReplayBody.data.sale.items[0].unit_hpp, '9500.00');

        const { rows: [dsOwnerReplay] } = await pool.query(
            `SELECT real_time_stock FROM public.event_daily_stocks
             WHERE period_id = $1 AND product_id = $2`,
            [periodId, prodA]
        );
        assert.equal(Number(dsOwnerReplay.real_time_stock), 2);

        // Verify previous SPG sale snapshot untouched via D6 detail endpoint
        const spgDetailAfterPriceChange = await fetch(`${baseUrl}/api/v1/sales/pos/my-history/${spgSale.id}`, {
            headers: { Origin: ORIGIN, Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgDetailAfterPriceChange.status, 200);
        const detailBody = await spgDetailAfterPriceChange.json();
        assert.equal(detailBody.data.sale.total_amount, '50000.00');
        assertNoFinancialLeakForSpg(detailBody.data.sale);

        // Cross-slice check (Slice 9): changing channel_kind once referenced in public.sales -> 409
        const chPatchRes = await fetch(`${baseUrl}/api/v1/sales-channels/${eventChannel}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                version: 1,
                channel_kind: 'DIRECT',
            }),
        });
        assert.equal(chPatchRes.status, 409);
    });

    it('menegakkan isolasi D6 /sales/pos/my-history & idempotency replay + re-otorisasi (401/403)', async () => {
        const anchor = await getWibTimeAnchor();
        const owner = await createTestUser({ suffix: 'owner3', role: 'SUPERADMIN' });
        const spg1 = await createTestUser({ suffix: 'spg3a', role: 'SPG' });
        const spg2 = await createTestUser({ suffix: 'spg3b', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const spg1Session = await insertActiveSession(spg1.id);
        const spg2Session = await insertActiveSession(spg2.id);

        const eventChannel = await createTestChannel({ suffix: 'ev_d6', channelKind: 'EVENT' });
        const catId = await createTestCategory('c3');
        const prodA = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'd6a',
            retailPrice: '12000.00',
            hpp: '6000.00',
        });

        const { periodId: period1 } = await createTestEventAndPeriod({
            suffix: 'd6p1',
            startsAt: new Date(anchor.pg_now.getTime() - 48 * 3600 * 1000).toISOString(),
            endsAt: new Date(anchor.pg_now.getTime() + 6 * 3600 * 1000).toISOString(),
        });
        const { periodId: period2 } = await createTestEventAndPeriod({
            suffix: 'd6p2',
            startsAt: new Date(anchor.pg_now.getTime() - 2 * 3600 * 1000).toISOString(),
            endsAt: new Date(anchor.pg_now.getTime() + 6 * 3600 * 1000).toISOString(),
        });

        const assign1Id = await assignSpgToPeriod({ periodId: period1, spgId: spg1.id, assignedBy: owner.id });
        await assignSpgToPeriod({ periodId: period1, spgId: spg2.id, assignedBy: owner.id });

        await dispatchAndConfirmStock({
            ownerCookie: ownerSession.cookieHeader,
            periodId: period1,
            targetDate: anchor.today,
            items: [{ product_id: prodA, quantity: 10 }],
        });

        // Seed 1 yesterday sale & 1 OTHER-period sale directly for spg1 to test D6 strict boundary isolation
        const yesterdaySaleId = randomUUID();
        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, period_id, transaction_date, transaction_at,
                timing_basis, payment_method, total_amount, status, created_by
             )
             VALUES ($1, 'POS', $2, $3, $4::date, $5::timestamptz, 'EXACT', 'TUNAI', 12000.00, 'POSTED', $6)`,
            [
                yesterdaySaleId,
                eventChannel,
                period1,
                anchor.yesterday,
                new Date(anchor.pg_now.getTime() - 24 * 3600 * 1000).toISOString(),
                spg1.id,
            ]
        );

        const otherPeriodSaleId = randomUUID();
        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, period_id, transaction_date, transaction_at,
                timing_basis, payment_method, total_amount, status, created_by
             )
             VALUES ($1, 'POS', $2, $3, $4::date, statement_timestamp(), 'EXACT', 'TUNAI', 12000.00, 'POSTED', $5)`,
            [otherPeriodSaleId, eventChannel, period2, anchor.today, spg1.id]
        );

        // spg2 sale today on period1
        const spg2SaleRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spg2Session.cookieHeader,
                'Idempotency-Key': 'spg2-sale-1',
            },
            body: JSON.stringify({
                channel_id: eventChannel,
                payment_method: 'TUNAI',
                items: [{ product_id: prodA, quantity: 1 }],
            }),
        });
        assert.equal(spg2SaleRes.status, 201);
        const spg2SaleId = (await spg2SaleRes.json()).data.sale.id;

        // spg1 sale today with Idempotency-Key
        const idemKey = 'spg1-idem-key';
        const spg1Body = {
            channel_id: eventChannel,
            payment_method: 'QRIS',
            items: [{ product_id: prodA, quantity: 2 }],
        };
        const spg1CreateRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spg1Session.cookieHeader,
                'Idempotency-Key': idemKey,
            },
            body: JSON.stringify(spg1Body),
        });
        assert.equal(spg1CreateRes.status, 201);
        const spg1SaleId = (await spg1CreateRes.json()).data.sale.id;

        // Idempotency replay: same key & payload -> 201, Idempotency-Replayed: true, stock NOT double-deducted, zero HPP
        const replayRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spg1Session.cookieHeader,
                'Idempotency-Key': idemKey,
            },
            body: JSON.stringify(spg1Body),
        });
        assert.equal(replayRes.status, 201);
        assert.equal(replayRes.headers.get('idempotency-replayed'), 'true');
        const replayBody = await replayRes.json();
        assert.equal(replayBody.data.sale.id, spg1SaleId);
        assertNoFinancialLeakForSpg(replayBody.data.sale);

        const { rows: [dsAfterReplay] } = await pool.query(
            `SELECT real_time_stock FROM public.event_daily_stocks
             WHERE period_id = $1 AND product_id = $2`,
            [period1, prodA]
        );
        assert.equal(Number(dsAfterReplay.real_time_stock), 7);

        // Idempotency mismatch payload -> 409
        const mismatchRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spg1Session.cookieHeader,
                'Idempotency-Key': idemKey,
            },
            body: JSON.stringify({
                channel_id: eventChannel,
                payment_method: 'TUNAI',
                items: [{ product_id: prodA, quantity: 2 }],
            }),
        });
        assert.equal(mismatchRes.status, 409);

        // D6 my-history happy-path 200 + filter/sort + zero HPP
        const historyRes = await fetch(
            `${baseUrl}/api/v1/sales/pos/my-history?payment_method=QRIS&sort_by=total_amount&sort_order=ASC`,
            { headers: { Origin: ORIGIN, Cookie: spg1Session.cookieHeader } }
        );
        assert.equal(historyRes.status, 200);
        const historyBody = await historyRes.json();
        assert.equal(historyBody.data.sales.length, 1);
        assert.equal(historyBody.data.sales[0].id, spg1SaleId);
        assert.equal(historyBody.data.summary.total_transactions, 1);
        assert.equal(historyBody.data.summary.total_revenue, '24000.00');
        assert.equal('total_hpp' in historyBody.data.summary, false);
        assertNoFinancialLeakForSpg(historyBody.data.sales[0]);

        // D6 unknown query params rejected 400 (list & detail)
        const badQueryRes = await fetch(
            `${baseUrl}/api/v1/sales/pos/my-history?period_id=${period1}`,
            { headers: { Origin: ORIGIN, Cookie: spg1Session.cookieHeader } }
        );
        assert.equal(badQueryRes.status, 400);

        const badDetailQueryRes = await fetch(
            `${baseUrl}/api/v1/sales/pos/my-history/${spg1SaleId}?include_hpp=true`,
            { headers: { Origin: ORIGIN, Cookie: spg1Session.cookieHeader } }
        );
        assert.equal(badDetailQueryRes.status, 400);

        // D6 detail isolation: other SPG (403), yesterday (403), other period (403), nonexistent UUID (404)
        for (const forbiddenId of [spg2SaleId, yesterdaySaleId, otherPeriodSaleId]) {
            const forbRes = await fetch(`${baseUrl}/api/v1/sales/pos/my-history/${forbiddenId}`, {
                headers: { Origin: ORIGIN, Cookie: spg1Session.cookieHeader },
            });
            assert.equal(forbRes.status, 403);
        }
        const notFoundRes = await fetch(`${baseUrl}/api/v1/sales/pos/my-history/${randomUUID()}`, {
            headers: { Origin: ORIGIN, Cookie: spg1Session.cookieHeader },
        });
        assert.equal(notFoundRes.status, 404);

        // Replay re-auth: reassign spg1 to period2 -> replay on idemKey from period1 returns 403!
        await pool.query(
            `UPDATE public.event_assignments SET revoked_at = clock_timestamp() WHERE id = $1`,
            [assign1Id]
        );
        const revokedReplayRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spg1Session.cookieHeader,
                'Idempotency-Key': idemKey,
            },
            body: JSON.stringify(spg1Body),
        });
        assert.equal(revokedReplayRes.status, 403);

        await assignSpgToPeriod({ periodId: period2, spgId: spg1.id, assignedBy: owner.id });
        const reassignedReplayRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spg1Session.cookieHeader,
                'Idempotency-Key': idemKey,
            },
            body: JSON.stringify(spg1Body),
        });
        assert.equal(reassignedReplayRes.status, 403);

        // Replay re-auth: revoke session -> 401
        await pool.query(
            `UPDATE public.user_sessions SET revoked_at = clock_timestamp() WHERE id = $1`,
            [spg1Session.sessionId]
        );
        const unauthReplayRes = await fetch(`${baseUrl}/api/v1/sales/pos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spg1Session.cookieHeader,
                'Idempotency-Key': idemKey,
            },
            body: JSON.stringify(spg1Body),
        });
        assert.equal(unauthReplayRes.status, 401);
    });

    it('menjamin konkurensi nyata PG (pg_blocking_pids): 2 kasir vs stok=3 [201,409] & Range Mutation Guard dua arah', async () => {
        let anchor = await getWibTimeAnchor();
        const msSinceMidnight = anchor.pg_now.getTime() - anchor.wib_midnight.getTime();
        const msUntilNextMidnight = anchor.next_wib_midnight.getTime() - anchor.pg_now.getTime();
        if (msUntilNextMidnight < 15000) {
            await new Promise((resolve) => setTimeout(resolve, msUntilNextMidnight + 1600));
            anchor = await getWibTimeAnchor();
        } else if (msSinceMidnight < 1500) {
            await new Promise((resolve) => setTimeout(resolve, 1600 - msSinceMidnight));
            anchor = await getWibTimeAnchor();
        }

        const owner = await createTestUser({ suffix: 'race_owner', role: 'SUPERADMIN' });
        const spg1 = await createTestUser({ suffix: 'race_spg1', role: 'SPG' });
        const spg2 = await createTestUser({ suffix: 'race_spg2', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);
        const spg1Session = await insertActiveSession(spg1.id);
        const spg2Session = await insertActiveSession(spg2.id);

        const eventChannel = await createTestChannel({ suffix: 'race_ev', channelKind: 'EVENT' });
        const catId = await createTestCategory('race_cat');
        const prodA = await createTestProduct({
            categoryId: catId,
            actorId: owner.id,
            suffix: 'race_a',
            retailPrice: '10000.00',
            hpp: '5000.00',
        });

        const { periodId } = await createTestEventAndPeriod({
            suffix: 'race_pos',
            startsAt: new Date(anchor.pg_now.getTime() - 2 * 3600 * 1000).toISOString(),
            endsAt: new Date(anchor.pg_now.getTime() + 6 * 3600 * 1000).toISOString(),
        });
        await assignSpgToPeriod({ periodId, spgId: spg1.id, assignedBy: owner.id });
        await assignSpgToPeriod({ periodId, spgId: spg2.id, assignedBy: owner.id });

        await dispatchAndConfirmStock({
            ownerCookie: ownerSession.cookieHeader,
            periodId,
            targetDate: anchor.today,
            items: [{ product_id: prodA, quantity: 3 }],
        });

        const receivedAtForShrink = new Date(anchor.wib_midnight.getTime() + 100).toISOString();
        const shrinkEndsAtIso = new Date(anchor.wib_midnight.getTime() + 500).toISOString();

        const { periodId: shrinkPeriod1Id } = await createTestEventAndPeriod({
            suffix: 'race_shrink1',
            startsAt: anchor.wib_midnight.toISOString(),
            endsAt: anchor.next_wib_midnight.toISOString(),
        });
        await dispatchAndConfirmStock({
            ownerCookie: ownerSession.cookieHeader,
            periodId: shrinkPeriod1Id,
            targetDate: anchor.today,
            items: [{ product_id: prodA, quantity: 4 }],
            receivedAt: receivedAtForShrink,
        });

        const { periodId: shrinkPeriod2Id } = await createTestEventAndPeriod({
            suffix: 'race_shrink2',
            startsAt: anchor.wib_midnight.toISOString(),
            endsAt: anchor.next_wib_midnight.toISOString(),
        });
        await dispatchAndConfirmStock({
            ownerCookie: ownerSession.cookieHeader,
            periodId: shrinkPeriod2Id,
            targetDate: anchor.today,
            items: [{ product_id: prodA, quantity: 4 }],
            receivedAt: receivedAtForShrink,
        });

        async function runTwoWayRace({ label, triggerMatcher, runPair, assertPair }) {
            const raceAppName = `ak_pos_race_${randomUUID().slice(0, 8)}`;
            const racePool = createRacePool(raceAppName);
            let raceServer;
            const abortController = new AbortController();
            const requests = [];

            let holdEquipped = false;
            const firstHeld = createDeferred();
            const releaseFirst = createDeferred();

            const raceDb = {
                query: (text, params) => racePool.query(text, params),
                pool: {
                    connect: async () => {
                        const client = await racePool.connect();
                        const rawQuery = client.query.bind(client);
                        let isHolder = false;
                        return {
                            query: async (sql, params) => {
                                const result = await rawQuery(sql, params);
                                if (
                                    typeof sql === 'string' &&
                                    !holdEquipped &&
                                    triggerMatcher(sql)
                                ) {
                                    holdEquipped = true;
                                    isHolder = true;
                                    firstHeld.resolve();
                                    await waitWithTimeout(releaseFirst.promise, 4000, `${label}: releaseFirst`);
                                }
                                return result;
                            },
                            release: (err) => {
                                if (isHolder) {
                                    releaseFirst.resolve();
                                }
                                return client.release(err);
                            },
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
                    await waitWithTimeout(endPromise, 3000, `${label}: racePool.end() setelah terminasi`);
                    dbConfirmed = true;
                } finally {
                    if (!dbConfirmed) {
                        unconfirmedRaceUsers.set(owner.id, owner);
                        unconfirmedRaceUsers.set(spg1.id, spg1);
                        unconfirmedRaceUsers.set(spg2.id, spg2);
                        unconfirmedRaceCategories.add(catId);
                        unconfirmedRaceProducts.add(prodA);
                        unconfirmedRaceChannels.add(eventChannel);
                        for (const evId of createdEventIds) unconfirmedRaceEvents.add(evId);
                        for (const pId of createdPeriodIds) unconfirmedRacePeriods.add(pId);
                        for (const aId of createdAssignmentIds) unconfirmedRaceAssignments.add(aId);
                    }
                }
            }
        }

        // Race 1 (wajib): 2 kasir SPG menjual masing-masing 2 unit dari real_time_stock = 3 -> PG block -> [201, 409], sisa stok = 1, tepat 1 sale
        await runTwoWayRace({
            label: 'Race 1 (2 SPG vs stock=3)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_daily_stocks') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqSpg1 = fetch(`${raceBaseUrl}/api/v1/sales/pos`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: spg1Session.cookieHeader,
                        'Idempotency-Key': `race1-spg1-${Date.now()}`,
                    },
                    body: JSON.stringify({
                        channel_id: eventChannel,
                        payment_method: 'TUNAI',
                        items: [{ product_id: prodA, quantity: 2 }],
                    }),
                });
                requests.push(reqSpg1);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqSpg1 FOR UPDATE event_daily_stocks');

                const reqSpg2 = fetch(`${raceBaseUrl}/api/v1/sales/pos`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: spg2Session.cookieHeader,
                        'Idempotency-Key': `race1-spg2-${Date.now()}`,
                    },
                    body: JSON.stringify({
                        channel_id: eventChannel,
                        payment_method: 'QRIS',
                        items: [{ product_id: prodA, quantity: 2 }],
                    }),
                });
                requests.push(reqSpg2);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqSpg1, reqSpg2]);
            },
            assertPair: async (res1, res2) => {
                assert.deepEqual([res1.status, res2.status].sort((a, b) => a - b), [201, 409]);

                const { rows: [dsRow] } = await pool.query(
                    `SELECT initial_stock, real_time_stock
                     FROM public.event_daily_stocks
                     WHERE period_id = $1 AND product_id = $2`,
                    [periodId, prodA]
                );
                assert.equal(Number(dsRow.initial_stock), 3);
                assert.equal(Number(dsRow.real_time_stock), 1);

                const { rows: [salesCount] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.sales WHERE period_id = $1`,
                    [periodId]
                );
                assert.equal(salesCount.cnt, 1);

                const { rows: [histCount] } = await pool.query(
                    `SELECT count(*)::int AS cnt
                     FROM public.stock_history sh
                     JOIN public.event_daily_stocks ds ON ds.id = sh.daily_stock_id
                     WHERE ds.period_id = $1 AND sh.action = 'SALE_POS'`,
                    [periodId]
                );
                assert.equal(histCount.cnt, 1);
            },
        });

        // Pre-check shrinkPeriod1Id bersih dari sales & assignment sebelum Race 2a
        const { rows: [preRace2aCheck] } = await pool.query(
            `SELECT
                (SELECT count(*)::int FROM public.sales WHERE period_id = $1) AS sales_cnt,
                (SELECT count(*)::int FROM public.event_assignments WHERE period_id = $1) AS assign_cnt`,
            [shrinkPeriod1Id]
        );
        assert.equal(preRace2aCheck.sales_cnt, 0);
        assert.equal(preRace2aCheck.assign_cnt, 0);

        // Race 2a: POST /sales/pos (FOR SHARE on event_periods) lalu PATCH shrink (FOR UPDATE) -> 201 vs 409 /transaksi penjualan event/i
        await runTwoWayRace({
            label: 'Race 2a (POS first vs shrink)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') &&
                sql.includes('FOR SHARE') &&
                sql.includes('server_now_iso'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqPos = fetch(`${raceBaseUrl}/api/v1/sales/pos`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race2a-pos-${Date.now()}`,
                    },
                    body: JSON.stringify({
                        period_id: shrinkPeriod1Id,
                        channel_id: eventChannel,
                        payment_method: 'TUNAI',
                        items: [{ product_id: prodA, quantity: 1 }],
                    }),
                });
                requests.push(reqPos);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqPos FOR SHARE event_periods');

                const reqShrink = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkPeriod1Id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: shrinkEndsAtIso,
                        version: 1,
                    }),
                });
                requests.push(reqShrink);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqPos, reqShrink]);
            },
            assertPair: async (resPos, resShrink) => {
                assert.equal(resPos.status, 201);
                assert.equal(resShrink.status, 409);
                const shrinkBody = await resShrink.json();
                assert.match(shrinkBody.message, /transaksi penjualan event/i);
            },
        });

        // Race 2b: PATCH shrink (FOR UPDATE on event_periods) lalu POST /sales/pos -> 200 vs 400, sales_cnt = 0, stok utuh 4
        await runTwoWayRace({
            label: 'Race 2b (Shrink first vs POS)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqShrink = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkPeriod2Id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: shrinkEndsAtIso,
                        version: 1,
                    }),
                });
                requests.push(reqShrink);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqShrink FOR UPDATE event_periods');

                const reqPos = fetch(`${raceBaseUrl}/api/v1/sales/pos`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race2b-pos-${Date.now()}`,
                    },
                    body: JSON.stringify({
                        period_id: shrinkPeriod2Id,
                        channel_id: eventChannel,
                        payment_method: 'TUNAI',
                        items: [{ product_id: prodA, quantity: 1 }],
                    }),
                });
                requests.push(reqPos);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqShrink, reqPos]);
            },
            assertPair: async (resShrink, resPos) => {
                assert.equal(resShrink.status, 200);
                assert.equal(resPos.status, 400);

                const { rows: [salesCount] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.sales WHERE period_id = $1`,
                    [shrinkPeriod2Id]
                );
                assert.equal(salesCount.cnt, 0);

                const { rows: [dsRow] } = await pool.query(
                    `SELECT real_time_stock FROM public.event_daily_stocks
                     WHERE period_id = $1 AND product_id = $2`,
                    [shrinkPeriod2Id, prodA]
                );
                assert.equal(Number(dsRow.real_time_stock), 4);
            },
        });
    });
});
