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
const TEST_PREFIX = `test_manual_sale_${Date.now()}`;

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
    throw new Error(`Timeout menunggu blokade lock PostgreSQL untuk ${applicationName}.`);
}

describe('Manual Sales & Owner Sales Read Integration (Slice 13)', () => {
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
    const unconfirmedRaceSnackboxes = new Set();
    const unconfirmedRaceChannels = new Set();
    const unconfirmedRacePartners = new Set();
    const unconfirmedRaceBranches = new Set();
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
        const snackboxIds = createdSnackboxIds.filter((id) => !unconfirmedRaceSnackboxes.has(id));
        const channelIds = createdChannelIds.filter((id) => !unconfirmedRaceChannels.has(id));
        const partnerIds = createdPartnerIds.filter((id) => !unconfirmedRacePartners.has(id));
        const branchIds = createdBranchIds.filter((id) => !unconfirmedRaceBranches.has(id));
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
    }

    afterEach(cleanupFixtures);

    after(async () => {
        await cleanupFixtures();
        if (closeServerFn) {
            await closeServerFn();
        }
    });

    async function createTestUser({ usernamePrefix, role }) {
        const suffix = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
        const username = `${TEST_PREFIX}_${usernamePrefix}_${suffix}`;
        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
                full_name, username, email, password, phone_number, address,
                role, is_active, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, true, false)
             RETURNING id, username, role`,
            [
                `${usernamePrefix} Test`,
                username,
                `${username}@example.com`,
                dummyHash,
                '08123456789',
                'Jl. Melati No. 5',
                role,
            ]
        );
        createdUserIds.push(user.id);
        return user;
    }

    async function createSessionForUser(userId) {
        const rawToken = generateToken();
        const tokenHash = hashToken(rawToken);
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '1 day')
             RETURNING id`,
            [userId, tokenHash]
        );
        return {
            sessionId: session.id,
            cookieHeader: `${authConfig.sessionCookieName}=${rawToken}`,
        };
    }

    async function getServerDates() {
        const { rows: [row] } = await pool.query(`
            SELECT
                to_char((now() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today,
                to_char(((now() AT TIME ZONE 'Asia/Jakarta')::date - 1), 'YYYY-MM-DD') AS yesterday,
                to_char(((now() AT TIME ZONE 'Asia/Jakarta')::date - 2), 'YYYY-MM-DD') AS two_days_ago,
                to_char(((now() AT TIME ZONE 'Asia/Jakarta')::date - 3), 'YYYY-MM-DD') AS three_days_ago,
                to_char(((now() AT TIME ZONE 'Asia/Jakarta')::date + 1), 'YYYY-MM-DD') AS tomorrow,
                to_char((now() - interval '1 hour') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS one_hour_ago_utc,
                to_char((now() + interval '1 hour') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS one_hour_ahead_utc,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date - 2)::timestamp) + interval '8 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS two_days_ago_08_wib,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date - 2)::timestamp) + interval '12 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS two_days_ago_12_wib,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date - 2)::timestamp) + interval '15 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS two_days_ago_15_wib,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date - 2)::timestamp) + interval '18 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS two_days_ago_18_wib,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date - 2)::timestamp) + interval '9 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS two_days_ago_09_wib,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date - 1)::timestamp) + interval '14 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS yesterday_14_wib,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date + 2)::timestamp) + interval '8 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS two_days_ahead_08_wib,
                to_char(
                    (((((now() AT TIME ZONE 'Asia/Jakarta')::date + 2)::timestamp) + interval '18 hours') AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                ) AS two_days_ahead_18_wib
        `);
        return row;
    }

    async function createCategoryViaApi(cookieHeader, name) {
        const res = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX}_${name}_${randomUUID().slice(0, 6)}`, is_active: true }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdCategoryIds.push(body.data.category.id);
        return body.data.category.id;
    }

    async function createProductViaApi(
        cookieHeader,
        categoryId,
        { name, retailPrice, hpp, canSellIndividually = true, isActive = true }
    ) {
        const res = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: categoryId,
                name: `${TEST_PREFIX}_${name}_${randomUUID().slice(0, 6)}`,
                retail_price: retailPrice,
                hpp,
                can_sell_individually: canSellIndividually,
                is_active: isActive,
            }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdProductIds.push(body.data.product.id);
        return body.data.product;
    }

    async function createChannelViaApi(cookieHeader, name, channelKind, isActive = true) {
        const res = await fetch(`${baseUrl}/api/v1/sales-channels`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX}_${name}_${randomUUID().slice(0, 6)}`,
                channel_kind: channelKind,
                is_active: isActive,
            }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdChannelIds.push(body.data.sales_channel.id);
        return body.data.sales_channel;
    }

    async function createPartnerViaApi(cookieHeader, name, isActive = true) {
        const res = await fetch(`${baseUrl}/api/v1/consignment-partners`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX}_${name}_${randomUUID().slice(0, 6)}`,
                is_active: isActive,
            }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdPartnerIds.push(body.data.partner.id);
        return body.data.partner;
    }

    async function createBranchViaApi(cookieHeader, partnerId, name, branchCode = null, isActive = true) {
        const res = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({
                partner_id: partnerId,
                name: `${TEST_PREFIX}_${name}_${randomUUID().slice(0, 6)}`,
                branch_code: branchCode,
                city: 'Jakarta Selatan',
                is_active: isActive,
            }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdBranchIds.push(body.data.branch.id);
        return body.data.branch;
    }

    async function createSnackboxViaApi(cookieHeader, { name, packagingCost, items, isActive = true }) {
        const res = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX}_${name}_${randomUUID().slice(0, 6)}`,
                packaging_cost: packagingCost,
                items,
                is_active: isActive,
                is_published: true,
            }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdSnackboxIds.push(body.data.snackbox.id);
        return body.data.snackbox;
    }

    async function createEventViaApi(cookieHeader, name, isActive = true) {
        const res = await fetch(`${baseUrl}/api/v1/events`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX}_${name}_${randomUUID().slice(0, 6)}`,
                is_active: isActive,
            }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdEventIds.push(body.data.event.id);
        return body.data.event;
    }

    async function createPeriodViaApi(cookieHeader, { eventId, location, startsAt, endsAt }) {
        const res = await fetch(`${baseUrl}/api/v1/event-periods`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify({
                event_id: eventId,
                location,
                starts_at: startsAt,
                ends_at: endsAt,
            }),
        });
        assert.equal(res.status, 201);
        const body = await res.json();
        createdPeriodIds.push(body.data.period.id);
        return body.data.period;
    }

    async function dispatchAndConfirmStock(cookieHeader, { periodId, stockDate, productId, qty, isHistorical = false, receivedAt }) {
        const dispatchRes = await fetch(`${baseUrl}/api/v1/stock-deliveries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
                'Idempotency-Key': `disp-${randomUUID()}`,
            },
            body: JSON.stringify({
                period_id: periodId,
                target_date: stockDate,
                items: [{ product_id: productId, quantity: qty }],
            }),
        });
        assert.equal(dispatchRes.status, 201);
        const dispatchBody = await dispatchRes.json();
        const item = dispatchBody.data.delivery.items[0];

        const confirmPayload = { version: item.version };
        if (isHistorical) {
            confirmPayload.confirmation_reason = 'Konfirmasi stok historis setup backfill test';
        }
        if (receivedAt) {
            confirmPayload.received_at = receivedAt;
        }

        const confirmRes = await fetch(`${baseUrl}/api/v1/stock-delivery-items/${item.id}/confirm`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookieHeader,
            },
            body: JSON.stringify(confirmPayload),
        });
        assert.equal(confirmRes.status, 200);
        return confirmRes.json();
    }

    it('1. RBAC Pre-Validation: ADMIN & SPG ditolak 403 di POST /sales, GET /sales, dan GET /sales/:id meski payload/query invalid, serta 401 & no-store', async () => {
        const admin = await createTestUser({ usernamePrefix: 'admin', role: 'ADMIN' });
        const spg = await createTestUser({ usernamePrefix: 'spg', role: 'SPG' });
        const adminSession = await createSessionForUser(admin.id);
        const spgSession = await createSessionForUser(spg.id);

        const unauthRes = await fetch(`${baseUrl}/api/v1/sales`);
        assert.equal(unauthRes.status, 401);
        assert.match(unauthRes.headers.get('cache-control') || '', /no-store/i);

        for (const cookie of [adminSession.cookieHeader, spgSession.cookieHeader]) {
            const postForbidden = await fetch(`${baseUrl}/api/v1/sales`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: cookie,
                },
                body: JSON.stringify({ invalid_field: 'tamper' }),
            });
            assert.equal(postForbidden.status, 403);
            assert.match(postForbidden.headers.get('cache-control') || '', /no-store/i);

            const listForbidden = await fetch(`${baseUrl}/api/v1/sales?unknown_param=1`, {
                headers: { Cookie: cookie },
            });
            assert.equal(listForbidden.status, 403);

            const detailForbidden = await fetch(`${baseUrl}/api/v1/sales/not-a-uuid?foo=bar`, {
                headers: { Cookie: cookie },
            });
            assert.equal(detailForbidden.status, 403);
        }
    });

    it('2. CONSIGNMENT: transaksi sukses (DATE_ONLY invoice date, net unit_price, server HPP, audit bebas PII), guard cabang/mitra/tanggal, & trigger guard Slice 9 (409)', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner', role: 'SUPERADMIN' });
        const ownerSession = await createSessionForUser(owner.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Roti');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Roti Keju',
            retailPrice: '15000.00',
            hpp: '7500.00',
        });

        const consignChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Konsinyasi', 'CONSIGNMENT');
        const partnerA = await createPartnerViaApi(ownerSession.cookieHeader, 'Transmart');
        const partnerB = await createPartnerViaApi(ownerSession.cookieHeader, 'Ranch Market');
        const inactivePartner = await createPartnerViaApi(ownerSession.cookieHeader, 'Mitra Nonaktif', true);
        const branchA = await createBranchViaApi(ownerSession.cookieHeader, partnerA.id, 'Bintaro', 'TM-BTN');
        const inactiveBranch = await createBranchViaApi(ownerSession.cookieHeader, partnerA.id, 'Cabang Tutup', 'TM-OFF', false);
        const branchUnderInactivePartner = await createBranchViaApi(
            ownerSession.cookieHeader,
            inactivePartner.id,
            'Cabang Mitra Mati',
            null,
            true
        );
        const deactivatePartnerRes = await fetch(
            `${baseUrl}/api/v1/consignment-partners/${inactivePartner.id}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ is_active: false, version: inactivePartner.version }),
            }
        );
        assert.equal(deactivatePartnerRes.status, 200);

        const missingBranchRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `consign-nobranch-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: consignChannel.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ product_id: prodA.id, quantity: 10, unit_price: '12000.00' }],
            }),
        });
        assert.equal(missingBranchRes.status, 400);

        const inactiveBranchRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `consign-inactbr-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: consignChannel.id,
                branch_id: inactiveBranch.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ product_id: prodA.id, quantity: 5, unit_price: '12000.00' }],
            }),
        });
        assert.equal(inactiveBranchRes.status, 400);

        const inactivePartnerRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `consign-inactpart-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: consignChannel.id,
                branch_id: branchUnderInactivePartner.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ product_id: prodA.id, quantity: 5, unit_price: '12000.00' }],
            }),
        });
        assert.equal(inactivePartnerRes.status, 400);

        const futureDateRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `consign-future-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: consignChannel.id,
                branch_id: branchA.id,
                transaction_date: dates.tomorrow,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ product_id: prodA.id, quantity: 5, unit_price: '12000.00' }],
            }),
        });
        assert.equal(futureDateRes.status, 400);

        const okRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `consign-ok-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                entry_reason: 'Invoice penitipan mingguan',
                channel_id: consignChannel.id,
                branch_id: branchA.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                customer_name: 'PIC Transmart Bintaro',
                customer_whatsapp: '+62 812-0000-1111',
                items: [{ product_id: prodA.id, quantity: 10, unit_price: '12000.00' }],
            }),
        });
        assert.equal(okRes.status, 201);
        const okBody = await okRes.json();
        const sale = okBody.data.sale;
        assert.equal(sale.entry_mode, 'OWNER_MANUAL');
        assert.equal(sale.channel_kind, 'CONSIGNMENT');
        assert.equal(sale.branch_id, branchA.id);
        assert.equal(sale.branch_code, 'TM-BTN');
        assert.equal(sale.partner_id, partnerA.id);
        assert.equal(sale.transaction_date, dates.yesterday);
        assert.equal(sale.transaction_at, null);
        assert.equal(sale.timing_basis, 'DATE_ONLY');
        assert.equal(sale.total_amount, '120000.00');
        assert.equal(sale.total_hpp, '75000.00');
        assert.equal(sale.gross_margin, '45000.00');
        assert.equal(sale.items[0].unit_price, '12000.00');
        assert.equal(sale.items[0].unit_hpp, '7500.00');

        const { rows: [auditRow] } = await pool.query(
            `SELECT action, after_data
             FROM public.audit_logs
             WHERE entity_type = 'SALE' AND entity_id = $1`,
            [sale.id]
        );
        assert.equal(auditRow.action, 'SALE_MANUAL_CREATE');
        assert.equal(auditRow.after_data.has_customer_name, true);
        assert.equal(auditRow.after_data.has_customer_whatsapp, true);
        assert.equal('customer_name' in auditRow.after_data, false);
        assert.equal('customer_whatsapp' in auditRow.after_data, false);

        // Cross-slice Slice 9 checks: reparent branch & change channel_kind must be blocked 409!
        const reparentRes = await fetch(`${baseUrl}/api/v1/consignment-branches/${branchA.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ partner_id: partnerB.id, version: branchA.version }),
        });
        assert.equal(reparentRes.status, 409);

        const changeKindRes = await fetch(`${baseUrl}/api/v1/sales-channels/${consignChannel.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ channel_kind: 'DIRECT', version: consignChannel.version }),
        });
        assert.equal(changeKindRes.status, 409);
    });

    it('3. ONLINE & DIRECT: Snackbox historis (INITIAL_FALLBACK vs HISTORY_DATE), OWNER_OVERRIDE tanpa ubah master, can_sell_individually=false komponen, & idempotency replay/re-auth', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner', role: 'SUPERADMIN' });
        const ownerSession = await createSessionForUser(owner.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Pastry');
        const prodStandalone = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Croissant',
            retailPrice: '18000.00',
            hpp: '8000.00',
            canSellIndividually: true,
        });
        const prodComponentOnly = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Mini Risoles',
            retailPrice: '4000.00',
            hpp: '2000.00',
            canSellIndividually: false,
        });
        const prodOverride = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Lemper Ayam',
            retailPrice: '5000.00',
            hpp: '2500.00',
            canSellIndividually: true,
        });
        const prodInactive = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Donat Nonaktif',
            retailPrice: '5000.00',
            hpp: '2000.00',
            isActive: false,
        });

        // Snackbox v1 at now(): packaging_cost = 1500, items = [prodStandalone x1, prodComponentOnly x2] -> HPP = 8000 + 2*2000 + 1500 = 13500
        const snackbox = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Snackbox Kantor',
            packagingCost: '1500.00',
            items: [
                { product_id: prodStandalone.id, quantity: 1 },
                { product_id: prodComponentOnly.id, quantity: 2 },
            ],
        });

        // Update snackbox v2: packaging_cost = 3000, items = [prodOverride x3] -> HPP v2 = 3*2500 + 3000 = 10500
        const sbPatchRes = await fetch(`${baseUrl}/api/v1/snackboxes/${snackbox.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                version: snackbox.version,
                packaging_cost: '3000.00',
                items: [{ product_id: prodOverride.id, quantity: 3 }],
            }),
        });
        assert.equal(sbPatchRes.status, 200);

        // Make v1 effective_at = yesterday (10:00 WIB) so transaction_date = two_days_ago hits INITIAL_FALLBACK -> v1 (1500 packaging), while today hits HISTORY_DATE -> v2 (3000 packaging)
        const { rows: sbVersions } = await pool.query(
            `SELECT id FROM public.snackbox_versions
             WHERE snackbox_id = $1
             ORDER BY effective_at ASC, id ASC`,
            [snackbox.id]
        );
        assert.equal(sbVersions.length, 2);
        await pool.query(
            `UPDATE public.snackbox_versions SET effective_at = $1::timestamptz WHERE id = $2`,
            [dates.yesterday_14_wib, sbVersions[0].id]
        );

        const onlineChannel = await createChannelViaApi(ownerSession.cookieHeader, 'WhatsApp Order', 'ONLINE');
        const directChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Penjualan Langsung', 'DIRECT');
        const inactiveSnackbox = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Snackbox Nonaktif',
            packagingCost: '1000.00',
            items: [{ product_id: prodStandalone.id, quantity: 1 }],
            isActive: false,
        });

        // Reject can_sell_individually = false sold standalone
        const forbiddenStandaloneRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-nosingle-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'QRIS',
                items: [{ product_id: prodComponentOnly.id, quantity: 2, unit_price: '4000.00' }],
            }),
        });
        assert.equal(forbiddenStandaloneRes.status, 400);

        // Reject branch_id on ONLINE/DIRECT, inactive snackbox, and inactive override component
        const branchOnOnlineRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-branch-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                branch_id: randomUUID(),
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'QRIS',
                items: [{ product_id: prodStandalone.id, quantity: 1, unit_price: '18000.00' }],
            }),
        });
        assert.equal(branchOnOnlineRes.status, 400);

        const inactiveSbRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-inactsb-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'QRIS',
                items: [{ snackbox_id: inactiveSnackbox.id, quantity: 1, unit_price: '20000.00' }],
            }),
        });
        assert.equal(inactiveSbRes.status, 400);

        const inactiveOverrideRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-inactcomp-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'QRIS',
                items: [
                    {
                        snackbox_id: snackbox.id,
                        quantity: 1,
                        unit_price: '20000.00',
                        components: [{ product_id: prodInactive.id, quantity_per_package: 2 }],
                    },
                ],
            }),
        });
        assert.equal(inactiveOverrideRes.status, 400);

        // Reject future transaction_at and WIB date mismatch
        const futureInstantRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-future-inst-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'EXACT',
                transaction_at: dates.one_hour_ahead_utc,
                payment_method: 'QRIS',
                items: [{ product_id: prodStandalone.id, quantity: 1, unit_price: '18000.00' }],
            }),
        });
        assert.equal(futureInstantRes.status, 400);

        const mismatchWibRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-mismatch-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'EXACT',
                transaction_at: dates.two_days_ago_15_wib,
                payment_method: 'QRIS',
                items: [{ product_id: prodStandalone.id, quantity: 1, unit_price: '18000.00' }],
            }),
        });
        assert.equal(mismatchWibRes.status, 400);

        // 3a. ONLINE DATE_ONLY on two_days_ago -> INITIAL_FALLBACK hits v1 (1500 packaging + prodStandalone + prodComponentOnly)
        const histFallbackRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-v1-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.two_days_ago,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ snackbox_id: snackbox.id, quantity: 2, unit_price: '25000.00' }],
            }),
        });
        assert.equal(histFallbackRes.status, 201);
        const histFallbackBody = await histFallbackRes.json();
        const sbItemV1 = histFallbackBody.data.sale.items[0];
        assert.equal(sbItemV1.snackbox_version_id, sbVersions[0].id);
        assert.equal(sbItemV1.composition_basis, 'INITIAL_FALLBACK');
        assert.equal(sbItemV1.packaging_cost_per_package, '1500.00');
        assert.equal(sbItemV1.unit_hpp, '13500.00');
        assert.equal(sbItemV1.hpp_total, '27000.00');
        assert.equal(sbItemV1.components.length, 2);

        // 3b. DIRECT EXACT with standalone + snackbox default v2 (HISTORY_DATE) + snackbox OWNER_OVERRIDE + Idempotency replay
        const directIdemKey = `direct-combo-${randomUUID()}`;
        const directPayload = {
            entry_mode: 'OWNER_MANUAL',
            channel_id: directChannel.id,
            transaction_date: dates.yesterday,
            timing_basis: 'EXACT',
            transaction_at: dates.yesterday_14_wib,
            payment_method: 'TUNAI',
            items: [
                { product_id: prodStandalone.id, quantity: 1, unit_price: '17000.00' },
                { snackbox_id: snackbox.id, quantity: 1, unit_price: '22000.00' },
                {
                    snackbox_id: snackbox.id,
                    quantity: 3,
                    unit_price: '15000.00',
                    components: [
                        { product_id: prodComponentOnly.id, quantity_per_package: 2 },
                        { product_id: prodOverride.id, quantity_per_package: 1 },
                    ],
                },
            ],
        };

        const directRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': directIdemKey,
            },
            body: JSON.stringify(directPayload),
        });
        assert.equal(directRes.status, 201);
        const directBody = await directRes.json();
        const directSale = directBody.data.sale;
        // Subtotal = 17000 + 22000 + 3*15000 = 84000
        assert.equal(directSale.total_amount, '84000.00');

        const standaloneItem = directSale.items.find((i) => i.product_id === prodStandalone.id);
        const sbHistItem = directSale.items.find(
            (i) => i.snackbox_id === snackbox.id && i.composition_basis === 'HISTORY_DATE'
        );
        const sbOverrideItem = directSale.items.find(
            (i) => i.snackbox_id === snackbox.id && i.composition_basis === 'OWNER_OVERRIDE'
        );
        assert.ok(standaloneItem);
        assert.equal(standaloneItem.unit_hpp, '8000.00');
        assert.ok(sbHistItem);
        assert.equal(sbHistItem.snackbox_version_id, sbVersions[0].id);
        assert.equal(sbHistItem.packaging_cost_per_package, '1500.00');
        assert.ok(sbOverrideItem);
        // OWNER_OVERRIDE on v1 packaging 1500: (2*2000 + 1*2500 + 1500) = 8000 * 3 = 24000
        assert.equal(sbOverrideItem.unit_hpp, '8000.00');
        assert.equal(sbOverrideItem.hpp_total, '24000.00');
        const compMini = sbOverrideItem.components.find((c) => c.product_id === prodComponentOnly.id);
        assert.ok(compMini);
        assert.equal(compMini.total_units_sold, 6);

        // 3c. Today hits v2 (HISTORY_DATE, packaging 3000, prodOverride x3 = 3*2500 + 3000 = 10500)
        const todayV2Res = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `online-v2-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'QRIS',
                items: [{ snackbox_id: snackbox.id, quantity: 2, unit_price: '20000.00' }],
            }),
        });
        assert.equal(todayV2Res.status, 201);
        const todayV2Sale = (await todayV2Res.json()).data.sale;
        assert.equal(todayV2Sale.items[0].snackbox_version_id, sbVersions[1].id);
        assert.equal(todayV2Sale.items[0].composition_basis, 'HISTORY_DATE');
        assert.equal(todayV2Sale.items[0].packaging_cost_per_package, '3000.00');
        assert.equal(todayV2Sale.items[0].unit_hpp, '10500.00');
        assert.equal(todayV2Sale.items[0].hpp_total, '21000.00');

        // Verify master snackbox_items remained untouched (still [prodOverride x3])
        const { rows: masterItems } = await pool.query(
            `SELECT product_id, quantity FROM public.snackbox_items WHERE snackbox_id = $1`,
            [snackbox.id]
        );
        assert.equal(masterItems.length, 1);
        assert.equal(masterItems[0].product_id, prodOverride.id);
        assert.equal(Number(masterItems[0].quantity), 3);

        // Replay exact same key + payload
        const replayRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': directIdemKey,
            },
            body: JSON.stringify(directPayload),
        });
        assert.equal(replayRes.status, 201);
        assert.equal(replayRes.headers.get('idempotency-replayed'), 'true');
        const replayBody = await replayRes.json();
        assert.equal(replayBody.data.sale.id, directSale.id);

        // Same key different payload -> 409
        const mismatchKeyRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': directIdemKey,
            },
            body: JSON.stringify({ ...directPayload, payment_method: 'QRIS' }),
        });
        assert.equal(mismatchKeyRes.status, 409);

        // FAILED idempotency record -> 409
        const failedKey = `direct-failed-${randomUUID()}`;
        await pool.query(
            `INSERT INTO public.idempotency_records (actor_scope, action, key, request_hash, state, completed_at)
             VALUES ($1, 'SALE_MANUAL_CREATE', $2, 'dummyhash', 'FAILED', now())`,
            [`user:${owner.id}`, failedKey]
        );
        const failedStateRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': failedKey,
            },
            body: JSON.stringify(directPayload),
        });
        assert.equal(failedStateRes.status, 409);

        // Replay after session revoked -> 401
        const logoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
        });
        assert.equal(logoutRes.status, 200);
        const replayAfterLogout = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': directIdemKey,
            },
            body: JSON.stringify(directPayload),
        });
        assert.equal(replayAfterLogout.status, 401);
    });

    it('4. OWNER_EVENT_BACKFILL: EXACT & DATE_ONLY histori harga, potong stok atomik + stock_history, event nonaktif & periode multi-hari berjalan vs tolak hari ini/snackbox/unit_price', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner', role: 'SUPERADMIN' });
        const ownerSession = await createSessionForUser(owner.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Event Bakery');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Brownies Event',
            retailPrice: '20000.00',
            hpp: '9000.00',
        });

        // Push initial price history back to 3 days ago, and simulate price hike effective 1 hour ago
        const { rows: [initPh] } = await pool.query(
            `SELECT id FROM public.product_price_histories WHERE product_id = $1 ORDER BY effective_at ASC LIMIT 1`,
            [prodA.id]
        );
        await pool.query(
            `UPDATE public.product_price_histories
             SET effective_at = ($1::date)::timestamptz
             WHERE id = $2`,
            [dates.three_days_ago, initPh.id]
        );
        const patchProdRes = await fetch(`${baseUrl}/api/v1/products/${prodA.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                version: prodA.version,
                retail_price: '28000.00',
                hpp: '14000.00',
            }),
        });
        assert.equal(patchProdRes.status, 200);

        const eventChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Booth Event', 'EVENT');
        const pastEvent = await createEventViaApi(ownerSession.cookieHeader, 'Expo Selesai', true);
        const endedPeriod = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: pastEvent.id,
            location: 'ICE BSD',
            startsAt: dates.two_days_ago_08_wib,
            endsAt: dates.two_days_ago_18_wib,
        });

        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: endedPeriod.id,
            stockDate: dates.two_days_ago,
            productId: prodA.id,
            qty: 10,
            isHistorical: true,
            receivedAt: dates.two_days_ago_09_wib,
        });

        const deactivateEventRes = await fetch(`${baseUrl}/api/v1/events/${pastEvent.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ is_active: false, version: pastEvent.version }),
        });
        assert.equal(deactivateEventRes.status, 200);

        const backfillExactRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `bf-exact-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Rekap struk kertas booth sore tertinggal',
                channel_id: eventChannel.id,
                period_id: endedPeriod.id,
                transaction_date: dates.two_days_ago,
                timing_basis: 'EXACT',
                transaction_at: dates.two_days_ago_15_wib,
                payment_method: 'QRIS',
                items: [{ product_id: prodA.id, quantity: 4 }],
            }),
        });
        assert.equal(backfillExactRes.status, 201);
        const bfExactBody = await backfillExactRes.json();
        const bfSale = bfExactBody.data.sale;
        assert.equal(bfSale.entry_mode, 'OWNER_EVENT_BACKFILL');
        assert.equal(bfSale.entry_reason, 'Rekap struk kertas booth sore tertinggal');
        // Derived historical retail price (20000) & HPP (9000), NOT current (28000 / 14000)!
        assert.equal(bfSale.total_amount, '80000.00');
        assert.equal(bfSale.total_hpp, '36000.00');
        assert.equal(bfSale.gross_margin, '44000.00');
        assert.equal(bfSale.items[0].product_price_history_id, initPh.id);
        assert.equal(bfSale.items[0].hpp_basis, 'HISTORY_EXACT');

        const { rows: [dsRow] } = await pool.query(
            `SELECT id, initial_stock, real_time_stock FROM public.event_daily_stocks
             WHERE period_id = $1 AND stock_date = $2::date AND product_id = $3`,
            [endedPeriod.id, dates.two_days_ago, prodA.id]
        );
        assert.equal(Number(dsRow.initial_stock), 10);
        assert.equal(Number(dsRow.real_time_stock), 6);

        const { rows: [shRow] } = await pool.query(
            `SELECT action, sale_id, available_before, available_after, reason, operation_key
             FROM public.stock_history
             WHERE daily_stock_id = $1 AND sale_id = $2`,
            [dsRow.id, bfSale.id]
        );
        assert.equal(shRow.action, 'SALE_EVENT_BACKFILL');
        assert.equal(Number(shRow.available_before), 10);
        assert.equal(Number(shRow.available_after), 6);
        assert.equal(shRow.reason, 'Rekap struk kertas booth sore tertinggal');
        assert.equal(shRow.operation_key, `SALE_EVENT_BACKFILL:${bfSale.id}`);

        // Insufficient stock -> 409 + stock remains 6
        const overStockRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `bf-over-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Melebihi sisa stok',
                channel_id: eventChannel.id,
                period_id: endedPeriod.id,
                transaction_date: dates.two_days_ago,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: prodA.id, quantity: 7 }],
            }),
        });
        assert.equal(overStockRes.status, 409);

        // Multi-day ongoing period: past day allowed, today rejected -> 400
        const ongoingEvent = await createEventViaApi(ownerSession.cookieHeader, 'Expo Multi-Hari', true);
        const ongoingPeriod = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: ongoingEvent.id,
            location: 'JCC',
            startsAt: dates.yesterday,
            endsAt: dates.tomorrow,
        });
        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: ongoingPeriod.id,
            stockDate: dates.yesterday,
            productId: prodA.id,
            qty: 5,
            isHistorical: true,
        });
        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: ongoingPeriod.id,
            stockDate: dates.today,
            productId: prodA.id,
            qty: 5,
            isHistorical: false,
        });

        const ongoingYesterdayRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `bf-ongoing-yday-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Backfill hari kemarin pada event multi-hari',
                channel_id: eventChannel.id,
                period_id: ongoingPeriod.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: prodA.id, quantity: 2 }],
            }),
        });
        assert.equal(ongoingYesterdayRes.status, 201);

        const ongoingTodayRejected = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `bf-ongoing-today-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Tidak boleh backfill hari ini',
                channel_id: eventChannel.id,
                period_id: ongoingPeriod.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: prodA.id, quantity: 1 }],
            }),
        });
        assert.equal(ongoingTodayRejected.status, 400);

        // Future period not started yet -> 400
        const futurePeriod = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: ongoingEvent.id,
            location: 'Future Hall',
            startsAt: dates.two_days_ahead_08_wib,
            endsAt: dates.two_days_ahead_18_wib,
        });
        const futurePeriodRes = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `bf-futurep-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Belum mulai',
                channel_id: eventChannel.id,
                period_id: futurePeriod.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: prodA.id, quantity: 1 }],
            }),
        });
        assert.equal(futurePeriodRes.status, 400);
    });

    it('5. GET /api/v1/sales & GET /api/v1/sales/:id: happy path 200, filter multi-kanal, summary tanpa double-count snackbox & bebas VOID, detail komponen, & tolak query asing', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner', role: 'SUPERADMIN' });
        const ownerSession = await createSessionForUser(owner.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Paket & Kue');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Kue Sus',
            retailPrice: '6000.00',
            hpp: '2500.00',
        });
        const prodB = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Pastel',
            retailPrice: '5000.00',
            hpp: '2000.00',
        });
        // Snackbox packaging 1000 + 2*2500 + 3*2000 = HPP 12000/pkg
        const sb = await createSnackboxViaApi(ownerSession.cookieHeader, {
            name: 'Box Rapat',
            packagingCost: '1000.00',
            items: [
                { product_id: prodA.id, quantity: 2 },
                { product_id: prodB.id, quantity: 3 },
            ],
        });

        const onlineChannel = await createChannelViaApi(ownerSession.cookieHeader, 'WA List', 'ONLINE');
        const consignChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Consign List', 'CONSIGNMENT');
        const partner = await createPartnerViaApi(ownerSession.cookieHeader, 'Partner List');
        const branch = await createBranchViaApi(ownerSession.cookieHeader, partner.id, 'Branch List');

        const { rows: [preRangeCount] } = await pool.query(
            `SELECT count(*)::int AS cnt
             FROM public.sales
             WHERE transaction_date >= $1::date
               AND transaction_date <= $2::date`,
            [dates.yesterday, dates.today]
        );

        // Sale 1 (ONLINE snackbox x2 @ 20000 -> rev 40000, hpp 24000)
        const s1Res = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `list-s1-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'QRIS',
                items: [{ snackbox_id: sb.id, quantity: 2, unit_price: '20000.00' }],
            }),
        });
        assert.equal(s1Res.status, 201);
        const s1 = (await s1Res.json()).data.sale;

        // Sale 2 (CONSIGNMENT prodA x5 @ 5500 -> rev 27500, hpp 12500)
        const s2Res = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `list-s2-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: consignChannel.id,
                branch_id: branch.id,
                transaction_date: dates.yesterday,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                items: [{ product_id: prodA.id, quantity: 5, unit_price: '5500.00' }],
            }),
        });
        assert.equal(s2Res.status, 201);
        const s2 = (await s2Res.json()).data.sale;

        // Sale 3 (VOIDED -> excluded from revenue/hpp/margin summary)
        const s3Res = await fetch(`${baseUrl}/api/v1/sales`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
                'Idempotency-Key': `list-s3-${randomUUID()}`,
            },
            body: JSON.stringify({
                entry_mode: 'OWNER_MANUAL',
                channel_id: onlineChannel.id,
                transaction_date: dates.today,
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: prodB.id, quantity: 10, unit_price: '5000.00' }],
            }),
        });
        assert.equal(s3Res.status, 201);
        const s3 = (await s3Res.json()).data.sale;
        await pool.query(
            `UPDATE public.sales
             SET status = 'VOID', voided_by = $1, voided_at = now(), void_reason = 'Uji exclude VOID'
             WHERE id = $2`,
            [owner.id, s3.id]
        );

        // Fixture-scoped summary assertions (isolated from any pre-existing DB data)
        const onlineListRes = await fetch(
            `${baseUrl}/api/v1/sales?channel_id=${onlineChannel.id}&sort_by=total_amount&sort_order=DESC&limit=20`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(onlineListRes.status, 200);
        const onlineListBody = await onlineListRes.json();
        assert.equal(onlineListBody.data.summary.total_transactions, 2);
        assert.equal(onlineListBody.data.summary.posted_transactions, 1);
        assert.equal(onlineListBody.data.summary.void_transactions, 1);
        assert.equal(onlineListBody.data.summary.total_revenue, '40000.00');
        assert.equal(onlineListBody.data.summary.total_hpp, '24000.00');
        assert.equal(onlineListBody.data.summary.total_gross_margin, '16000.00');

        const filterConsignRes = await fetch(
            `${baseUrl}/api/v1/sales?channel_kind=CONSIGNMENT&partner_id=${partner.id}&branch_id=${branch.id}`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(filterConsignRes.status, 200);
        const filterConsignBody = await filterConsignRes.json();
        assert.equal(filterConsignBody.data.sales.length, 1);
        assert.equal(filterConsignBody.data.sales[0].id, s2.id);
        assert.equal(filterConsignBody.data.summary.total_revenue, '27500.00');
        assert.equal(filterConsignBody.data.summary.total_hpp, '12500.00');
        assert.equal(filterConsignBody.data.summary.total_gross_margin, '15000.00');

        const compactSalesRes = await fetch(
            `${baseUrl}/api/v1/sales?channel_kind=CONSIGNMENT&partner_id=${partner.id}&branch_id=${branch.id}&include_items=false`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(compactSalesRes.status, 200);
        const compactSalesBody = await compactSalesRes.json();
        assert.equal(compactSalesBody.data.sales.length, 1);
        assert.equal('items' in compactSalesBody.data.sales[0], false);
        assert.equal(compactSalesBody.data.sales[0].total_hpp, '12500.00');
        assert.equal(compactSalesBody.data.sales[0].gross_margin, '15000.00');

        if (preRangeCount.cnt === 0) {
            const listAllRes = await fetch(
                `${baseUrl}/api/v1/sales?from_date=${dates.yesterday}&to_date=${dates.today}&sort_by=total_amount&sort_order=DESC&limit=20`,
                { headers: { Cookie: ownerSession.cookieHeader } }
            );
            assert.equal(listAllRes.status, 200);
            const listAllBody = await listAllRes.json();
            assert.equal(listAllBody.data.summary.total_transactions, 3);
            assert.equal(listAllBody.data.summary.posted_transactions, 2);
            assert.equal(listAllBody.data.summary.void_transactions, 1);
            assert.equal(listAllBody.data.summary.total_revenue, '67500.00');
            assert.equal(listAllBody.data.summary.total_hpp, '36500.00');
            assert.equal(listAllBody.data.summary.total_gross_margin, '31000.00');
        }

        const detailRes = await fetch(`${baseUrl}/api/v1/sales/${s1.id}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(detailRes.status, 200);
        const detailBody = await detailRes.json();
        assert.equal(detailBody.data.sale.items[0].components.length, 2);
        assert.equal(detailBody.data.sale.items[0].components[0].total_units_sold > 0, true);
        assert.equal('unit_price' in detailBody.data.sale.items[0].components[0], false);

        const extraQueryDetail = await fetch(`${baseUrl}/api/v1/sales/${s1.id}?extra=1`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(extraQueryDetail.status, 400);

        const notFoundDetail = await fetch(`${baseUrl}/api/v1/sales/${randomUUID()}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(notFoundDetail.status, 404);
    });

    it('6. Real PG Race Tests (pg_blocking_pids): Backfill Stock Contention, Two-Way Range Mutation Guard (Backfill vs Shrink), & Consignment Sale vs Branch Reparent', async () => {
        const owner = await createTestUser({ usernamePrefix: 'owner_race', role: 'SUPERADMIN' });
        const ownerSession = await createSessionForUser(owner.id);
        const dates = await getServerDates();

        const catId = await createCategoryViaApi(ownerSession.cookieHeader, 'Race Cat');
        const prodA = await createProductViaApi(ownerSession.cookieHeader, catId, {
            name: 'Roti Race',
            retailPrice: '10000.00',
            hpp: '5000.00',
        });

        const eventChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Race Event Ch', 'EVENT');
        const consignChannel = await createChannelViaApi(ownerSession.cookieHeader, 'Race Consign Ch', 'CONSIGNMENT');
        const partner1 = await createPartnerViaApi(ownerSession.cookieHeader, 'Race Partner 1');
        const partner2 = await createPartnerViaApi(ownerSession.cookieHeader, 'Race Partner 2');
        const raceBranch = await createBranchViaApi(ownerSession.cookieHeader, partner1.id, 'Race Branch A');
        const raceBranchB = await createBranchViaApi(ownerSession.cookieHeader, partner1.id, 'Race Branch B');

        const raceEvent = await createEventViaApi(ownerSession.cookieHeader, 'Race Backfill Event', true);
        const stockRacePeriod = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: raceEvent.id,
            location: 'Race Stock Hall',
            startsAt: dates.two_days_ago_08_wib,
            endsAt: dates.two_days_ago_18_wib,
        });
        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: stockRacePeriod.id,
            stockDate: dates.two_days_ago,
            productId: prodA.id,
            qty: 3,
            isHistorical: true,
            receivedAt: dates.two_days_ago_09_wib,
        });

        const shrinkPeriodA = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: raceEvent.id,
            location: 'Shrink Guard A',
            startsAt: dates.two_days_ago_08_wib,
            endsAt: dates.two_days_ago_18_wib,
        });
        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: shrinkPeriodA.id,
            stockDate: dates.two_days_ago,
            productId: prodA.id,
            qty: 5,
            isHistorical: true,
            receivedAt: dates.two_days_ago_09_wib,
        });

        const shrinkPeriodB = await createPeriodViaApi(ownerSession.cookieHeader, {
            eventId: raceEvent.id,
            location: 'Shrink Guard B',
            startsAt: dates.two_days_ago_08_wib,
            endsAt: dates.two_days_ago_18_wib,
        });
        await dispatchAndConfirmStock(ownerSession.cookieHeader, {
            periodId: shrinkPeriodB.id,
            stockDate: dates.two_days_ago,
            productId: prodA.id,
            qty: 5,
            isHistorical: true,
            receivedAt: dates.two_days_ago_09_wib,
        });

        async function runTwoWayRace({ label, triggerMatcher, runPair, assertPair }) {
            const raceAppName = `ak_manual_race_${randomUUID().slice(0, 8)}`;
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
                        unconfirmedRaceCategories.add(catId);
                        unconfirmedRaceProducts.add(prodA.id);
                        unconfirmedRaceChannels.add(eventChannel.id);
                        unconfirmedRaceChannels.add(consignChannel.id);
                        unconfirmedRacePartners.add(partner1.id);
                        unconfirmedRacePartners.add(partner2.id);
                        unconfirmedRaceBranches.add(raceBranch.id);
                        unconfirmedRaceBranches.add(raceBranchB.id);
                        for (const evId of createdEventIds) unconfirmedRaceEvents.add(evId);
                        for (const pId of createdPeriodIds) unconfirmedRacePeriods.add(pId);
                    }
                }
            }
        }

        // Race 1: 2 parallel OWNER_EVENT_BACKFILL (qty 2 each) against stock = 3 -> [201, 409], final stock = 1
        await runTwoWayRace({
            label: 'Race 1 (2 Backfill vs stock=3)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_daily_stocks') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const req1 = fetch(`${raceBaseUrl}/api/v1/sales`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-bf1-${randomUUID()}`,
                    },
                    body: JSON.stringify({
                        entry_mode: 'OWNER_EVENT_BACKFILL',
                        entry_reason: 'Race backfill 1',
                        channel_id: eventChannel.id,
                        period_id: stockRacePeriod.id,
                        transaction_date: dates.two_days_ago,
                        timing_basis: 'DATE_ONLY',
                        payment_method: 'TUNAI',
                        items: [{ product_id: prodA.id, quantity: 2 }],
                    }),
                });
                requests.push(req1);

                await waitWithTimeout(firstHeld.promise, 4000, 'req1 FOR UPDATE event_daily_stocks');

                const req2 = fetch(`${raceBaseUrl}/api/v1/sales`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-bf2-${randomUUID()}`,
                    },
                    body: JSON.stringify({
                        entry_mode: 'OWNER_EVENT_BACKFILL',
                        entry_reason: 'Race backfill 2',
                        channel_id: eventChannel.id,
                        period_id: stockRacePeriod.id,
                        transaction_date: dates.two_days_ago,
                        timing_basis: 'DATE_ONLY',
                        payment_method: 'QRIS',
                        items: [{ product_id: prodA.id, quantity: 2 }],
                    }),
                });
                requests.push(req2);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([req1, req2]);
            },
            assertPair: async (res1, res2) => {
                assert.deepEqual([res1.status, res2.status].sort((a, b) => a - b), [201, 409]);

                const { rows: [ds] } = await pool.query(
                    `SELECT real_time_stock FROM public.event_daily_stocks
                     WHERE period_id = $1 AND product_id = $2`,
                    [stockRacePeriod.id, prodA.id]
                );
                assert.equal(Number(ds.real_time_stock), 1);

                const { rows: [cnt] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.sales WHERE period_id = $1`,
                    [stockRacePeriod.id]
                );
                assert.equal(cnt.cnt, 1);
            },
        });

        // Race 2a: Backfill holds event_periods FOR SHARE -> Shrink blocks on FOR UPDATE -> [201, 409]
        await runTwoWayRace({
            label: 'Race 2a (Backfill first vs Shrink)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') &&
                sql.includes('FOR SHARE') &&
                sql.includes('period_start_wib_date'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqBackfill = fetch(`${raceBaseUrl}/api/v1/sales`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-2a-bf-${randomUUID()}`,
                    },
                    body: JSON.stringify({
                        entry_mode: 'OWNER_EVENT_BACKFILL',
                        entry_reason: 'Transaksi sore jam 15 WIB',
                        channel_id: eventChannel.id,
                        period_id: shrinkPeriodA.id,
                        transaction_date: dates.two_days_ago,
                        timing_basis: 'EXACT',
                        transaction_at: dates.two_days_ago_15_wib,
                        payment_method: 'TUNAI',
                        items: [{ product_id: prodA.id, quantity: 1 }],
                    }),
                });
                requests.push(reqBackfill);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqBackfill FOR SHARE event_periods');

                const reqShrink = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkPeriodA.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: dates.two_days_ago_12_wib,
                        version: shrinkPeriodA.version,
                    }),
                });
                requests.push(reqShrink);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqBackfill, reqShrink]);
            },
            assertPair: async (resBackfill, resShrink) => {
                assert.equal(resBackfill.status, 201);
                assert.equal(resShrink.status, 409);
                const shrinkBody = await resShrink.json();
                assert.match(shrinkBody.message, /transaksi penjualan event/i);
            },
        });

        // Race 2b: Shrink holds event_periods FOR UPDATE -> Backfill blocks -> [200, 400], sales_cnt = 0
        await runTwoWayRace({
            label: 'Race 2b (Shrink first vs Backfill)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqShrink = fetch(`${raceBaseUrl}/api/v1/event-periods/${shrinkPeriodB.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: dates.two_days_ago_12_wib,
                        version: shrinkPeriodB.version,
                    }),
                });
                requests.push(reqShrink);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqShrink FOR UPDATE event_periods');

                const reqBackfill = fetch(`${raceBaseUrl}/api/v1/sales`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-2b-bf-${randomUUID()}`,
                    },
                    body: JSON.stringify({
                        entry_mode: 'OWNER_EVENT_BACKFILL',
                        entry_reason: 'Transaksi sore jam 15 WIB',
                        channel_id: eventChannel.id,
                        period_id: shrinkPeriodB.id,
                        transaction_date: dates.two_days_ago,
                        timing_basis: 'EXACT',
                        transaction_at: dates.two_days_ago_15_wib,
                        payment_method: 'TUNAI',
                        items: [{ product_id: prodA.id, quantity: 1 }],
                    }),
                });
                requests.push(reqBackfill);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqShrink, reqBackfill]);
            },
            assertPair: async (resShrink, resBackfill) => {
                assert.equal(resShrink.status, 200);
                assert.equal(resBackfill.status, 400);

                const { rows: [cnt] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.sales WHERE period_id = $1`,
                    [shrinkPeriodB.id]
                );
                assert.equal(cnt.cnt, 0);

                const { rows: [ds] } = await pool.query(
                    `SELECT real_time_stock FROM public.event_daily_stocks WHERE period_id = $1 AND product_id = $2`,
                    [shrinkPeriodB.id, prodA.id]
                );
                assert.equal(Number(ds.real_time_stock), 5);
            },
        });

        // Race 3: CONSIGNMENT sale holds consignment_branches FOR SHARE -> Branch Reparent blocks on FOR UPDATE -> [201, 409]
        await runTwoWayRace({
            label: 'Race 3 (CONSIGNMENT sale vs Branch reparent)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.consignment_branches') && sql.includes('FOR SHARE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqSale = fetch(`${raceBaseUrl}/api/v1/sales`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-3-consign-${randomUUID()}`,
                    },
                    body: JSON.stringify({
                        entry_mode: 'OWNER_MANUAL',
                        channel_id: consignChannel.id,
                        branch_id: raceBranch.id,
                        transaction_date: dates.yesterday,
                        timing_basis: 'DATE_ONLY',
                        payment_method: 'TRANSFER',
                        items: [{ product_id: prodA.id, quantity: 3, unit_price: '9500.00' }],
                    }),
                });
                requests.push(reqSale);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqSale FOR SHARE consignment_branches');

                const reqReparent = fetch(`${raceBaseUrl}/api/v1/consignment-branches/${raceBranch.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        partner_id: partner2.id,
                        version: raceBranch.version,
                    }),
                });
                requests.push(reqReparent);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqSale, reqReparent]);
            },
            assertPair: async (resSale, resReparent) => {
                assert.equal(resSale.status, 201);
                assert.equal(resReparent.status, 409);
                const body = await resReparent.json();
                assert.match(body.message, /mitra \(partner_id\)/i);
            },
        });

        // Race 3b: Branch Deactivate holds consignment_branches FOR UPDATE -> CONSIGNMENT sale blocks on FOR SHARE -> [200, 400]
        await runTwoWayRace({
            label: 'Race 3b (Branch deactivate first vs CONSIGNMENT sale)',
            triggerMatcher: (sql) =>
                sql.includes('FROM public.consignment_branches') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqDeactivate = fetch(`${raceBaseUrl}/api/v1/consignment-branches/${raceBranchB.id}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        is_active: false,
                        version: raceBranchB.version,
                    }),
                });
                requests.push(reqDeactivate);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqDeactivate FOR UPDATE consignment_branches');

                const reqSale = fetch(`${raceBaseUrl}/api/v1/sales`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                        'Idempotency-Key': `race-3b-consign-${randomUUID()}`,
                    },
                    body: JSON.stringify({
                        entry_mode: 'OWNER_MANUAL',
                        channel_id: consignChannel.id,
                        branch_id: raceBranchB.id,
                        transaction_date: dates.yesterday,
                        timing_basis: 'DATE_ONLY',
                        payment_method: 'TRANSFER',
                        items: [{ product_id: prodA.id, quantity: 3, unit_price: '9500.00' }],
                    }),
                });
                requests.push(reqSale);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqDeactivate, reqSale]);
            },
            assertPair: async (resDeactivate, resSale) => {
                assert.equal(resDeactivate.status, 200);
                assert.equal(resSale.status, 400);
                const body = await resSale.json();
                assert.match(body.message, /tidak aktif/i);

                const { rows: [cnt] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.sales WHERE branch_id = $1`,
                    [raceBranchB.id]
                );
                assert.equal(cnt.cnt, 0);
            },
        });
    });
});
