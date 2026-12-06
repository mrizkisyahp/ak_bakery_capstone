const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { getTodayWib } = require('../../src/utils/wibDate.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_fin_${Date.now()}`;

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

function addDaysToYmd(ymd, deltaDays) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().slice(0, 10);
}

describe('Finance Non-Penjualan Integration + Race Tests (Slice 15)', () => {
    let closeServerFn;
    let baseUrl;
    let dummyHash;
    const authConfig = loadAuthConfig();

    const createdUserIds = [];
    const createdIncomeCategoryIds = [];
    const createdExpenseCategoryIds = [];
    const createdIncomeIds = [];
    const createdExpenseIds = [];
    const createdEventIds = [];
    const createdPeriodIds = [];
    const createdPartnerIds = [];
    const createdBranchIds = [];

    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceIncomeCategories = new Set();
    const unconfirmedRaceExpenseCategories = new Set();
    const unconfirmedRaceIncomes = new Set();
    const unconfirmedRaceExpenses = new Set();
    const unconfirmedRacePartners = new Set();
    const unconfirmedRaceBranches = new Set();

    before(async () => {
        dummyHash = await hashPassword('PasswordKuat123!');
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
    });

    async function cleanupFixtures() {
        const userIds = createdUserIds.filter((id) => !unconfirmedRaceUsers.has(id));
        const incCatIds = createdIncomeCategoryIds.filter((id) => !unconfirmedRaceIncomeCategories.has(id));
        const expCatIds = createdExpenseCategoryIds.filter((id) => !unconfirmedRaceExpenseCategories.has(id));
        const incIds = createdIncomeIds.filter((id) => !unconfirmedRaceIncomes.has(id));
        const expIds = createdExpenseIds.filter((id) => !unconfirmedRaceExpenses.has(id));
        const eventIds = createdEventIds.slice();
        const periodIds = createdPeriodIds.slice();
        const partnerIds = createdPartnerIds.filter((id) => !unconfirmedRacePartners.has(id));
        const branchIds = createdBranchIds.filter((id) => !unconfirmedRaceBranches.has(id));

        if (userIds.length > 0) {
            const scopes = userIds.map((id) => `user:${id}`);
            await pool.query('DELETE FROM public.idempotency_records WHERE actor_scope = ANY($1::text[])', [
                scopes,
            ]);
            await pool.query('DELETE FROM public.audit_logs WHERE actor_id = ANY($1::uuid[])', [
                userIds,
            ]);
        }

        if (expIds.length > 0 || expCatIds.length > 0 || periodIds.length > 0 || branchIds.length > 0 || userIds.length > 0) {
            await pool.query(
                `DELETE FROM public.expenses
                 WHERE ($1::uuid[] <> '{}'::uuid[] AND id = ANY($1::uuid[]))
                    OR ($2::uuid[] <> '{}'::uuid[] AND category_id = ANY($2::uuid[]))
                    OR ($3::uuid[] <> '{}'::uuid[] AND period_id = ANY($3::uuid[]))
                    OR ($4::uuid[] <> '{}'::uuid[] AND branch_id = ANY($4::uuid[]))
                    OR ($5::uuid[] <> '{}'::uuid[] AND created_by = ANY($5::uuid[]))`,
                [expIds, expCatIds, periodIds, branchIds, userIds]
            );
        }

        if (incIds.length > 0 || incCatIds.length > 0 || userIds.length > 0) {
            await pool.query(
                `DELETE FROM public.incomes
                 WHERE ($1::uuid[] <> '{}'::uuid[] AND id = ANY($1::uuid[]))
                    OR ($2::uuid[] <> '{}'::uuid[] AND category_id = ANY($2::uuid[]))
                    OR ($3::uuid[] <> '{}'::uuid[] AND created_by = ANY($3::uuid[]))`,
                [incIds, incCatIds, userIds]
            );
        }

        if (expCatIds.length > 0) {
            await pool.query('DELETE FROM public.expense_categories WHERE id = ANY($1::uuid[])', [
                expCatIds,
            ]);
        }
        if (incCatIds.length > 0) {
            await pool.query('DELETE FROM public.income_categories WHERE id = ANY($1::uuid[])', [
                incCatIds,
            ]);
        }
        if (periodIds.length > 0 || eventIds.length > 0) {
            await pool.query(
                `DELETE FROM public.event_periods
                 WHERE ($1::uuid[] <> '{}'::uuid[] AND id = ANY($1::uuid[]))
                    OR ($2::uuid[] <> '{}'::uuid[] AND event_id = ANY($2::uuid[]))`,
                [periodIds, eventIds]
            );
        }
        if (eventIds.length > 0) {
            await pool.query('DELETE FROM public.events WHERE id = ANY($1::uuid[])', [eventIds]);
        }
        if (branchIds.length > 0 || partnerIds.length > 0) {
            await pool.query(
                `DELETE FROM public.consignment_branches
                 WHERE ($1::uuid[] <> '{}'::uuid[] AND id = ANY($1::uuid[]))
                    OR ($2::uuid[] <> '{}'::uuid[] AND partner_id = ANY($2::uuid[]))`,
                [branchIds, partnerIds]
            );
        }
        if (partnerIds.length > 0) {
            await pool.query('DELETE FROM public.consignment_partners WHERE id = ANY($1::uuid[])', [
                partnerIds,
            ]);
        }
        if (userIds.length > 0) {
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [
                userIds,
            ]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [userIds]);
        }

        createdUserIds.length = 0;
        createdUserIds.push(...unconfirmedRaceUsers.keys());
        createdIncomeCategoryIds.length = 0;
        createdIncomeCategoryIds.push(...unconfirmedRaceIncomeCategories);
        createdExpenseCategoryIds.length = 0;
        createdExpenseCategoryIds.push(...unconfirmedRaceExpenseCategories);
        createdIncomeIds.length = 0;
        createdIncomeIds.push(...unconfirmedRaceIncomes);
        createdExpenseIds.length = 0;
        createdExpenseIds.push(...unconfirmedRaceExpenses);
        createdPartnerIds.length = 0;
        createdPartnerIds.push(...unconfirmedRacePartners);
        createdBranchIds.length = 0;
        createdBranchIds.push(...unconfirmedRaceBranches);
        createdEventIds.length = 0;
        createdPeriodIds.length = 0;
    }

    afterEach(async () => {
        await cleanupFixtures();
    });

    after(async () => {
        try {
            await cleanupFixtures();
        } finally {
            if (closeServerFn) {
                await closeServerFn();
            }
        }
    });

    async function createActor(role = 'SUPERADMIN', suffix = randomUUID().slice(0, 8)) {
        const username = `${TEST_PREFIX}_${role.toLowerCase()}_${suffix}`;
        const email = `${username}@example.test`;
        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
                full_name, username, email, password, phone_number, address, role, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, false)
             RETURNING id, username, role`,
            [
                `Actor ${suffix}`,
                username,
                email,
                dummyHash,
                '08123456789',
                'Depok',
                role,
            ]
        );
        createdUserIds.push(user.id);

        const rawToken = generateToken();
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '1 hour')
             RETURNING id`,
            [user.id, hashToken(rawToken)]
        );

        return {
            id: user.id,
            username: user.username,
            role: user.role,
            sessionId: session.id,
            cookie: `${authConfig.sessionCookieName}=${rawToken}`,
        };
    }

    async function api(path, { method = 'GET', cookie, body, headers = {}, targetBaseUrl = baseUrl, signal } = {}) {
        const reqHeaders = {
            Origin: ORIGIN,
            ...headers,
        };
        if (cookie) {
            reqHeaders.Cookie = cookie;
        }
        if (body !== undefined) {
            reqHeaders['Content-Type'] = 'application/json';
        }
        const res = await fetch(`${targetBaseUrl}${path}`, {
            method,
            headers: reqHeaders,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal,
        });
        const text = await res.text();
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            json = { raw: text };
        }
        return { status: res.status, headers: res.headers, body: json };
    }

    it('menolak SPG & ADMIN pre-validation 403 di seluruh endpoint keuangan non-penjualan, serta menjaga Cache-Control: no-store', async () => {
        const spg = await createActor('SPG');
        const admin = await createActor('ADMIN');
        const owner = await createActor('SUPERADMIN');

        // Unauthenticated -> 401
        const unauth = await api('/api/v1/incomes');
        assert.equal(unauth.status, 401);
        assert.match(unauth.headers.get('cache-control') || '', /no-store/i);

        for (const actor of [spg, admin]) {
            const paths = [
                { method: 'GET', path: '/api/v1/income-categories' },
                { method: 'GET', path: '/api/v1/income-categories/not-a-uuid?extra=1' },
                { method: 'POST', path: '/api/v1/income-categories', body: {} },
                { method: 'PATCH', path: '/api/v1/income-categories/not-a-uuid', body: {} },
                { method: 'GET', path: '/api/v1/expense-categories' },
                { method: 'GET', path: '/api/v1/expense-categories/not-a-uuid?extra=1' },
                { method: 'POST', path: '/api/v1/expense-categories', body: {} },
                { method: 'PATCH', path: '/api/v1/expense-categories/not-a-uuid', body: {} },
                { method: 'GET', path: '/api/v1/incomes' },
                { method: 'GET', path: '/api/v1/incomes/not-a-uuid?extra=1' },
                { method: 'POST', path: '/api/v1/incomes', body: {} }, // missing Idempotency-Key + invalid body
                { method: 'PATCH', path: '/api/v1/incomes/not-a-uuid', body: {} },
                { method: 'POST', path: '/api/v1/incomes/not-a-uuid/void', body: {} },
                { method: 'GET', path: '/api/v1/expenses' },
                { method: 'GET', path: '/api/v1/expenses/not-a-uuid?extra=1' },
                { method: 'POST', path: '/api/v1/expenses', body: {} }, // missing Idempotency-Key + invalid body
                { method: 'PATCH', path: '/api/v1/expenses/not-a-uuid', body: {} },
                { method: 'POST', path: '/api/v1/expenses/not-a-uuid/void', body: {} },
            ];

            for (const item of paths) {
                const res = await api(item.path, {
                    method: item.method,
                    cookie: actor.cookie,
                    body: item.body,
                });
                assert.equal(
                    res.status,
                    403,
                    `${actor.role} ${item.method} ${item.path} expected 403, got ${res.status}`
                );
                assert.match(res.headers.get('cache-control') || '', /no-store/i);
            }
        }

        // SUPERADMIN empty list smoke check
        const okInc = await api('/api/v1/income-categories', { cookie: owner.cookie });
        assert.equal(okInc.status, 200);
        assert.match(okInc.headers.get('cache-control') || '', /no-store/i);
    });

    it('income_categories CRUD, duplicate 409, ubah income_class sebelum dipakai & blokir 409 setelah dipakai (termasuk VOID)', async () => {
        const owner = await createActor('SUPERADMIN');
        const todayWib = getTodayWib();

        const c1 = await api('/api/v1/income-categories', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX}_Hibah`, income_class: 'OTHER_REVENUE' },
        });
        assert.equal(c1.status, 201);
        const catId = c1.body.data.income_category.id;
        createdIncomeCategoryIds.push(catId);
        assert.equal(c1.body.data.income_category.income_class, 'OTHER_REVENUE');
        assert.equal(c1.body.data.income_category.version, 1);

        // Duplicate case-insensitive 409
        const dup = await api('/api/v1/income-categories', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX.toUpperCase()}_HIBAH`, income_class: 'CAPITAL' },
        });
        assert.equal(dup.status, 409);

        // Before use -> change income_class allowed
        const p1 = await api(`/api/v1/income-categories/${catId}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 1, income_class: 'CAPITAL' },
        });
        assert.equal(p1.status, 200);
        assert.equal(p1.body.data.income_category.income_class, 'CAPITAL');
        assert.equal(p1.body.data.income_category.version, 2);

        // List happy path & GET /:id & emptyQuerySchema
        const list = await api(
            `/api/v1/income-categories?is_active=true&income_class=CAPITAL&search=${encodeURIComponent(TEST_PREFIX)}&sort_by=name&sort_order=asc`,
            { cookie: owner.cookie }
        );
        assert.equal(list.status, 200);
        assert.ok(list.body.data.income_categories.some((c) => c.id === catId));

        const detail = await api(`/api/v1/income-categories/${catId}`, { cookie: owner.cookie });
        assert.equal(detail.status, 200);
        assert.equal(detail.body.data.income_category.id, catId);

        const badQuery = await api(`/api/v1/income-categories/${catId}?extra=1`, { cookie: owner.cookie });
        assert.equal(badQuery.status, 400);

        // Record income using this category
        const inc = await api('/api/v1/incomes', {
            method: 'POST',
            cookie: owner.cookie,
            headers: { 'Idempotency-Key': `inc-cat-lock-${randomUUID()}` },
            body: {
                category_id: catId,
                transaction_date: todayWib,
                amount: '50000.00',
                payment_method: 'TRANSFER',
            },
        });
        assert.equal(inc.status, 201);
        const incomeId = inc.body.data.income.id;
        createdIncomeIds.push(incomeId);

        // Rename & deactivate allowed after use
        const p2 = await api(`/api/v1/income-categories/${catId}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 2, name: `${TEST_PREFIX}_Modal_Owner`, is_active: false },
        });
        assert.equal(p2.status, 200);
        assert.equal(p2.body.data.income_category.is_active, false);

        // Change income_class blocked 409
        const blockedClass = await api(`/api/v1/income-categories/${catId}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 3, income_class: 'OTHER_REVENUE' },
        });
        assert.equal(blockedClass.status, 409);
        assert.match(blockedClass.body.message, /income_class/);

        // VOID income -> STILL blocked 409
        const voidRes = await api(`/api/v1/incomes/${incomeId}/void`, {
            method: 'POST',
            cookie: owner.cookie,
            body: { version: 1, void_reason: 'Batal uji kategori' },
        });
        assert.equal(voidRes.status, 200);

        const stillBlocked = await api(`/api/v1/income-categories/${catId}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 3, income_class: 'OTHER_REVENUE' },
        });
        assert.equal(stillBlocked.status, 409);
    });

    it('expense_categories CRUD, report_treatment nullable & 3 nilai D1, clear ke null, dan filter UNCLASSIFIED', async () => {
        const owner = await createActor('SUPERADMIN');

        const cNull = await api('/api/v1/expense-categories', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX}_Lain` },
        });
        assert.equal(cNull.status, 201);
        const nullId = cNull.body.data.expense_category.id;
        createdExpenseCategoryIds.push(nullId);
        assert.equal(cNull.body.data.expense_category.report_treatment, null);

        const cOp = await api('/api/v1/expense-categories', {
            method: 'POST',
            cookie: owner.cookie,
            body: {
                name: `${TEST_PREFIX}_Sewa_Tenant`,
                report_treatment: 'OPERATING_EXPENSE',
            },
        });
        assert.equal(cOp.status, 201);
        const opId = cOp.body.data.expense_category.id;
        createdExpenseCategoryIds.push(opId);

        const badRt = await api('/api/v1/expense-categories', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX}_Invalid`, report_treatment: 'TAX' },
        });
        assert.equal(badRt.status, 400);

        const dup = await api('/api/v1/expense-categories', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX.toLowerCase()}_lain` },
        });
        assert.equal(dup.status, 409);

        // Clear report_treatment back to null
        const cleared = await api(`/api/v1/expense-categories/${opId}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 1, report_treatment: null },
        });
        assert.equal(cleared.status, 200);
        assert.equal(cleared.body.data.expense_category.report_treatment, null);
        assert.equal(cleared.body.data.expense_category.version, 2);

        const unclassifiedList = await api(
            `/api/v1/expense-categories?report_treatment=UNCLASSIFIED&search=${encodeURIComponent(TEST_PREFIX)}`,
            { cookie: owner.cookie }
        );
        assert.equal(unclassifiedList.status, 200);
        assert.equal(unclassifiedList.body.data.expense_categories.length, 2);

        const detail = await api(`/api/v1/expense-categories/${opId}`, { cookie: owner.cookie });
        assert.equal(detail.status, 200);

        const badDetail = await api(`/api/v1/expense-categories/${opId}?x=1`, { cookie: owner.cookie });
        assert.equal(badDetail.status, 400);
    });

    it('incomes lifecycle lengkap: Idempotency replay/conflict/revoked 401, koreksi (keep old inactive category vs block new inactive), VOID & summary', async () => {
        const owner1 = await createActor('SUPERADMIN', 'o1');
        const owner2 = await createActor('SUPERADMIN', 'o2');
        const todayWib = getTodayWib();
        const futureDateWib = addDaysToYmd(todayWib, 2);

        const catOtherRes = await api('/api/v1/income-categories', {
            method: 'POST',
            cookie: owner1.cookie,
            body: { name: `${TEST_PREFIX}_Other`, income_class: 'OTHER_REVENUE' },
        });
        assert.equal(catOtherRes.status, 201);
        const catCapRes = await api('/api/v1/income-categories', {
            method: 'POST',
            cookie: owner1.cookie,
            body: { name: `${TEST_PREFIX}_Capital`, income_class: 'CAPITAL' },
        });
        assert.equal(catCapRes.status, 201);
        const catInactiveRes = await api('/api/v1/income-categories', {
            method: 'POST',
            cookie: owner1.cookie,
            body: { name: `${TEST_PREFIX}_Inactive`, income_class: 'OTHER_REVENUE', is_active: false },
        });
        assert.equal(catInactiveRes.status, 201);
        const catOtherId = catOtherRes.body.data.income_category.id;
        const catCapId = catCapRes.body.data.income_category.id;
        const catInactiveId = catInactiveRes.body.data.income_category.id;
        createdIncomeCategoryIds.push(catOtherId, catCapId, catInactiveId);

        // Validation guards
        assert.equal(
            (await api('/api/v1/incomes', {
                method: 'POST',
                cookie: owner1.cookie,
                body: { category_id: catOtherId, transaction_date: todayWib, amount: '1000', payment_method: 'TUNAI' },
            })).status,
            400 // missing Idempotency-Key
        );
        assert.equal(
            (await api('/api/v1/incomes', {
                method: 'POST',
                cookie: owner1.cookie,
                headers: { 'Idempotency-Key': `inc-bad-cat-${randomUUID()}` },
                body: { category_id: catInactiveId, transaction_date: todayWib, amount: '1000', payment_method: 'TUNAI' },
            })).status,
            400 // inactive category
        );
        assert.equal(
            (await api('/api/v1/incomes', {
                method: 'POST',
                cookie: owner1.cookie,
                headers: { 'Idempotency-Key': `inc-future-${randomUUID()}` },
                body: { category_id: catOtherId, transaction_date: futureDateWib, amount: '1000', payment_method: 'TUNAI' },
            })).status,
            400 // future WIB date
        );

        // Create with Idempotency-Key via owner2 (to test replay after session revoke)
        const idemKey = `inc-create-${randomUUID()}`;
        const createPayload = {
            category_id: catOtherId,
            transaction_date: todayWib,
            amount: '150000.50',
            payment_method: 'QRIS',
            description: 'Penjualan aset oven bekas',
        };
        const created = await api('/api/v1/incomes', {
            method: 'POST',
            cookie: owner2.cookie,
            headers: { 'Idempotency-Key': idemKey },
            body: createPayload,
        });
        assert.equal(created.status, 201);
        const inc1 = created.body.data.income;
        createdIncomeIds.push(inc1.id);
        assert.equal(inc1.transaction_date, todayWib);
        assert.equal(inc1.amount, '150000.50');
        assert.equal(inc1.created_by_username, owner2.username);
        assert.equal(inc1.voided_by_username, null);
        assert.equal(inc1.status, 'POSTED');

        // Replay same key & payload
        const replay = await api('/api/v1/incomes', {
            method: 'POST',
            cookie: owner2.cookie,
            headers: { 'Idempotency-Key': idemKey },
            body: createPayload,
        });
        assert.equal(replay.status, 201);
        assert.equal(replay.headers.get('idempotency-replayed'), 'true');
        assert.equal(replay.body.data.income.id, inc1.id);

        // Replay same key & different payload -> 409
        const conflict = await api('/api/v1/incomes', {
            method: 'POST',
            cookie: owner2.cookie,
            headers: { 'Idempotency-Key': idemKey },
            body: { ...createPayload, amount: '160000.00' },
        });
        assert.equal(conflict.status, 409);

        // Revoke owner2 session -> replay -> 401
        await pool.query('UPDATE public.user_sessions SET revoked_at = now() WHERE id = $1', [
            owner2.sessionId,
        ]);
        const revokedReplay = await api('/api/v1/incomes', {
            method: 'POST',
            cookie: owner2.cookie,
            headers: { 'Idempotency-Key': idemKey },
            body: createPayload,
        });
        assert.equal(revokedReplay.status, 401);

        // Deactivate catOtherId -> PATCH inc1 keeping same category works, switching to catInactiveId fails
        const deactRes = await api(`/api/v1/income-categories/${catOtherId}`, {
            method: 'PATCH',
            cookie: owner1.cookie,
            body: { version: 1, is_active: false },
        });
        assert.equal(deactRes.status, 200);

        const switchInactive = await api(`/api/v1/incomes/${inc1.id}`, {
            method: 'PATCH',
            cookie: owner1.cookie,
            body: { version: 1, reason: 'Ubah kategori nonaktif', category_id: catInactiveId },
        });
        assert.equal(switchInactive.status, 400);

        const patchOk = await api(`/api/v1/incomes/${inc1.id}`, {
            method: 'PATCH',
            cookie: owner1.cookie,
            body: {
                version: 1,
                reason: 'Koreksi nominal dan hapus deskripsi',
                amount: '200000.00',
                description: null,
            },
        });
        assert.equal(patchOk.status, 200);
        assert.equal(patchOk.body.data.income.amount, '200000.00');
        assert.equal(patchOk.body.data.income.description, null);
        assert.equal(patchOk.body.data.income.version, 2);
        assert.equal(patchOk.body.data.income.category_is_active, false);

        const detail = await api(`/api/v1/incomes/${inc1.id}`, { cookie: owner1.cookie });
        assert.equal(detail.status, 200);
        assert.deepEqual(detail.body.data.income, patchOk.body.data.income);
        assert.equal((await api(`/api/v1/incomes/${inc1.id}?bad=1`, { cookie: owner1.cookie })).status, 400);

        // Create 2 more incomes: CAPITAL 500000 & OTHER_REVENUE 75000 (then VOID)
        const incCap = await api('/api/v1/incomes', {
            method: 'POST',
            cookie: owner1.cookie,
            headers: { 'Idempotency-Key': `inc-cap-${randomUUID()}` },
            body: {
                category_id: catCapId,
                transaction_date: todayWib,
                amount: '500000.00',
                payment_method: 'TRANSFER',
                description: `${TEST_PREFIX}_modal`,
            },
        });
        assert.equal(incCap.status, 201);
        createdIncomeIds.push(incCap.body.data.income.id);

        // Reactivate catOtherId to insert 3rd income, then VOID
        const reactivateRes = await api(`/api/v1/income-categories/${catOtherId}`, {
            method: 'PATCH',
            cookie: owner1.cookie,
            body: { version: 2, is_active: true },
        });
        assert.equal(reactivateRes.status, 200);
        const incVoidTarget = await api('/api/v1/incomes', {
            method: 'POST',
            cookie: owner1.cookie,
            headers: { 'Idempotency-Key': `inc-v-${randomUUID()}` },
            body: {
                category_id: catOtherId,
                transaction_date: todayWib,
                amount: '75000.00',
                payment_method: 'TUNAI',
            },
        });
        assert.equal(incVoidTarget.status, 201);
        const incVoidId = incVoidTarget.body.data.income.id;
        createdIncomeIds.push(incVoidId);

        const voided = await api(`/api/v1/incomes/${incVoidId}/void`, {
            method: 'POST',
            cookie: owner1.cookie,
            body: { version: 1, void_reason: 'Salah input ganda' },
        });
        assert.equal(voided.status, 200);
        assert.equal(voided.body.data.income.status, 'VOID');
        assert.equal(voided.body.data.income.voided_by_username, owner1.username);
        assert.equal(voided.body.data.income.void_reason, 'Salah input ganda');
        assert.ok(voided.body.data.income.voided_at);

        // Re-void & PATCH after VOID -> 409
        assert.equal(
            (await api(`/api/v1/incomes/${incVoidId}/void`, {
                method: 'POST',
                cookie: owner1.cookie,
                body: { version: 2, void_reason: 'Ulang' },
            })).status,
            409
        );
        assert.equal(
            (await api(`/api/v1/incomes/${incVoidId}`, {
                method: 'PATCH',
                cookie: owner1.cookie,
                body: { version: 2, reason: 'Edit setelah VOID', amount: '1000.00' },
            })).status,
            409
        );

        // Scoped GET /incomes summary (isolated by search or verify category filters)
        const listOther = await api(
            `/api/v1/incomes?category_id=${catOtherId}&from_date=${todayWib}&to_date=${todayWib}`,
            { cookie: owner1.cookie }
        );
        assert.equal(listOther.status, 200);
        assert.equal(listOther.body.data.summary.total_transactions, 2);
        assert.equal(listOther.body.data.summary.posted_transactions, 1);
        assert.equal(listOther.body.data.summary.void_transactions, 1);
        assert.equal(listOther.body.data.summary.total_other_revenue, '200000.00');
        assert.equal(listOther.body.data.summary.total_capital, '0.00');
        assert.equal(listOther.body.data.summary.total_posted_amount, '200000.00');

        const listCap = await api(`/api/v1/incomes?category_id=${catCapId}`, { cookie: owner1.cookie });
        assert.equal(listCap.status, 200);
        assert.equal(listCap.body.data.summary.total_capital, '500000.00');
        assert.equal(listCap.body.data.summary.total_other_revenue, '0.00');
    });

    it('expenses lifecycle lengkap: GENERAL/EVENT/CONSIGNMENT, blokir reparent cabang, tukar scope, VOID & summary 3 blok D1', async () => {
        const owner = await createActor('SUPERADMIN');
        const todayWib = getTodayWib();
        const tomorrowWib = addDaysToYmd(todayWib, 1);

        // Categories for all treatments + null
        const mkExpCat = async (suffix, reportTreatment) => {
            const res = await api('/api/v1/expense-categories', {
                method: 'POST',
                cookie: owner.cookie,
                body: { name: `${TEST_PREFIX}_${suffix}`, report_treatment: reportTreatment },
            });
            assert.equal(res.status, 201);
            const id = res.body.data.expense_category.id;
            createdExpenseCategoryIds.push(id);
            return id;
        };
        const catOpId = await mkExpCat('Op', 'OPERATING_EXPENSE');
        const catCogsId = await mkExpCat('Cogs', 'COGS_PURCHASE');
        const catDrawId = await mkExpCat('Draw', 'OWNER_DRAW_OR_PETTY_CASH');
        const catNullId = await mkExpCat('Unclass', null);

        // Event + Period
        const evRes = await api('/api/v1/events', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX}_Event` },
        });
        assert.equal(evRes.status, 201);
        const eventId = evRes.body.data.event.id;
        createdEventIds.push(eventId);

        const epRes = await api('/api/v1/event-periods', {
            method: 'POST',
            cookie: owner.cookie,
            body: {
                event_id: eventId,
                starts_at: todayWib,
                ends_at: tomorrowWib,
                location: 'Hall A',
            },
        });
        assert.equal(epRes.status, 201);
        const periodId = epRes.body.data.period.id;
        createdPeriodIds.push(periodId);

        // Partners & Branches
        const p1Res = await api('/api/v1/consignment-partners', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX}_Partner1` },
        });
        assert.equal(p1Res.status, 201);
        const partner1Id = p1Res.body.data.partner.id;
        createdPartnerIds.push(partner1Id);

        const p2Res = await api('/api/v1/consignment-partners', {
            method: 'POST',
            cookie: owner.cookie,
            body: { name: `${TEST_PREFIX}_Partner2` },
        });
        assert.equal(p2Res.status, 201);
        const partner2Id = p2Res.body.data.partner.id;
        createdPartnerIds.push(partner2Id);

        const b1Res = await api('/api/v1/consignment-branches', {
            method: 'POST',
            cookie: owner.cookie,
            body: { partner_id: partner1Id, name: `${TEST_PREFIX}_BranchActive` },
        });
        assert.equal(b1Res.status, 201);
        const branch1Id = b1Res.body.data.branch.id;
        createdBranchIds.push(branch1Id);

        const bInactiveRes = await api('/api/v1/consignment-branches', {
            method: 'POST',
            cookie: owner.cookie,
            body: { partner_id: partner1Id, name: `${TEST_PREFIX}_BranchInactive`, is_active: false },
        });
        assert.equal(bInactiveRes.status, 201);
        const branchInactiveId = bInactiveRes.body.data.branch.id;
        createdBranchIds.push(branchInactiveId);

        // Reject both period_id & branch_id -> 400; reject inactive branch -> 400
        assert.equal(
            (await api('/api/v1/expenses', {
                method: 'POST',
                cookie: owner.cookie,
                headers: { 'Idempotency-Key': `exp-both-${randomUUID()}` },
                body: {
                    category_id: catOpId,
                    transaction_date: todayWib,
                    amount: '10000',
                    payment_method: 'TUNAI',
                    period_id: periodId,
                    branch_id: branch1Id,
                },
            })).status,
            400
        );
        assert.equal(
            (await api('/api/v1/expenses', {
                method: 'POST',
                cookie: owner.cookie,
                headers: { 'Idempotency-Key': `exp-inact-${randomUUID()}` },
                body: {
                    category_id: catOpId,
                    transaction_date: todayWib,
                    amount: '10000',
                    payment_method: 'TUNAI',
                    branch_id: branchInactiveId,
                },
            })).status,
            400
        );

        const mkExp = async (payload) => {
            const res = await api('/api/v1/expenses', {
                method: 'POST',
                cookie: owner.cookie,
                headers: { 'Idempotency-Key': `exp-${randomUUID()}` },
                body: payload,
            });
            assert.equal(res.status, 201);
            createdExpenseIds.push(res.body.data.expense.id);
            return res.body.data.expense;
        };

        const expGeneral = await mkExp({
            category_id: catOpId,
            transaction_date: todayWib,
            amount: '120000.00',
            payment_method: 'TRANSFER',
            description: `${TEST_PREFIX}_Listrik`,
        });
        assert.equal(expGeneral.scope, 'GENERAL');

        const expEvent = await mkExp({
            category_id: catCogsId,
            transaction_date: todayWib,
            amount: '300000.00',
            payment_method: 'QRIS',
            period_id: periodId,
            description: `${TEST_PREFIX}_Bahan_Event`,
        });
        assert.equal(expEvent.scope, 'EVENT');
        assert.equal(expEvent.event_id, eventId);

        const expConsign = await mkExp({
            category_id: catDrawId,
            transaction_date: todayWib,
            amount: '80000.00',
            payment_method: 'TUNAI',
            branch_id: branch1Id,
            description: `${TEST_PREFIX}_Antar_Cabang`,
        });
        assert.equal(expConsign.scope, 'CONSIGNMENT');
        assert.equal(expConsign.partner_id, partner1Id);

        const expUnclass = await mkExp({
            category_id: catNullId,
            transaction_date: todayWib,
            amount: '50000.00',
            payment_method: 'TUNAI',
            description: `${TEST_PREFIX}_Lainnya`,
        });
        assert.equal(expUnclass.category_report_treatment, null);

        const expToVoid = await mkExp({
            category_id: catOpId,
            transaction_date: todayWib,
            amount: '99999.00',
            payment_method: 'TUNAI',
            description: `${TEST_PREFIX}_VoidTarget`,
        });

        // Verify consignment branch reparent partner_id blocked 409 because referenced in public.expenses
        const reparentRes = await api(`/api/v1/consignment-branches/${branch1Id}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 1, partner_id: partner2Id },
        });
        assert.equal(reparentRes.status, 409);
        assert.match(reparentRes.body.message, /transaksi keuangan/i);

        // PATCH scope EVENT -> CONSIGNMENT without clearing period_id fails 400
        assert.equal(
            (await api(`/api/v1/expenses/${expEvent.id}`, {
                method: 'PATCH',
                cookie: owner.cookie,
                body: { version: 1, reason: 'Lupa clear period', branch_id: branch1Id },
            })).status,
            400
        );

        // PATCH scope EVENT -> CONSIGNMENT with explicit period_id: null works
        const toConsign = await api(`/api/v1/expenses/${expEvent.id}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: {
                version: 1,
                reason: 'Pindah ke cabang',
                period_id: null,
                branch_id: branch1Id,
            },
        });
        assert.equal(toConsign.status, 200);
        assert.equal(toConsign.body.data.expense.scope, 'CONSIGNMENT');
        assert.equal(toConsign.body.data.expense.period_id, null);
        assert.equal(toConsign.body.data.expense.branch_id, branch1Id);

        // Switch back to GENERAL
        const toGeneral = await api(`/api/v1/expenses/${expEvent.id}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: {
                version: 2,
                reason: 'Ubah ke umum',
                branch_id: null,
            },
        });
        assert.equal(toGeneral.status, 200);
        assert.equal(toGeneral.body.data.expense.scope, 'GENERAL');

        // VOID expToVoid
        const voidRes = await api(`/api/v1/expenses/${expToVoid.id}/void`, {
            method: 'POST',
            cookie: owner.cookie,
            body: { version: 1, void_reason: 'Salah catat' },
        });
        assert.equal(voidRes.status, 200);
        assert.equal(voidRes.body.data.expense.status, 'VOID');

        // Scoped GET /expenses summary with TEST_PREFIX search
        const listAll = await api(
            `/api/v1/expenses?search=${encodeURIComponent(TEST_PREFIX)}&from_date=${todayWib}&to_date=${todayWib}`,
            { cookie: owner.cookie }
        );
        assert.equal(listAll.status, 200);
        assert.equal(listAll.body.data.summary.total_transactions, 5);
        assert.equal(listAll.body.data.summary.posted_transactions, 4);
        assert.equal(listAll.body.data.summary.void_transactions, 1);
        assert.equal(listAll.body.data.summary.total_posted_amount, '550000.00');
        assert.equal(listAll.body.data.summary.total_operating_expense, '120000.00');
        assert.equal(listAll.body.data.summary.total_cogs_purchase, '300000.00');
        assert.equal(listAll.body.data.summary.total_owner_draw_or_petty_cash, '80000.00');
        assert.equal(listAll.body.data.summary.total_unclassified, '50000.00');
        assert.equal(listAll.body.data.summary.unclassified_posted_transactions, 1);

        // Scoped partner filter
        const byPartner = await api(`/api/v1/expenses?partner_id=${partner1Id}`, { cookie: owner.cookie });
        assert.equal(byPartner.status, 200);
        assert.equal(byPartner.body.data.expenses.length, 1);
        assert.equal(byPartner.body.data.expenses[0].id, expConsign.id);

        const detail = await api(`/api/v1/expenses/${expConsign.id}`, { cookie: owner.cookie });
        assert.equal(detail.status, 200);
        assert.equal((await api(`/api/v1/expenses/${expConsign.id}?x=1`, { cookie: owner.cookie })).status, 400);
    });

    it('Race test PostgreSQL (pg_blocking_pids): POST income vs PATCH category (2 arah), double VOID income/expense, VOID vs PATCH income (2 arah), POST expense vs reparent cabang (2 arah)', async () => {
        const owner = await createActor('SUPERADMIN', 'race');
        const todayWib = getTodayWib();
        const raceAppName = `ak_fin_race_${randomUUID().slice(0, 8)}`;
        const racePool = createRacePool(raceAppName);

        let pauseConfig = null;
        const wrappedDb = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const inner = await racePool.connect();
                    return {
                        query: async (sql, params) => {
                            if (pauseConfig && pauseConfig.match(sql, params)) {
                                pauseConfig.matchCount += 1;
                                const myCount = pauseConfig.matchCount;
                                if (myCount === (pauseConfig.onCount || 1)) {
                                    pauseConfig.onEnter.resolve();
                                    await waitWithTimeout(
                                        pauseConfig.onRelease.promise,
                                        4500,
                                        `race barrier (${pauseConfig.label})`
                                    );
                                }
                            }
                            return inner.query(sql, params);
                        },
                        release: (err) => inner.release(err),
                    };
                },
            },
        };

        const raceApp = app.createApp({ db: wrappedDb });
        await raceApp.init();
        const raceServer = http.createServer(raceApp);
        await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
        const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

        const abortController = new AbortController();
        const raceMeta = {
            incomeCategoryIds: [],
            expenseCategoryIds: [],
            incomeIds: [],
            expenseIds: [],
            partnerIds: [],
            branchIds: [],
        };

        let testError = null;
        try {
            // Setup fixtures via normal API
            const mkIncCat = async (suffix, cls) => {
                const res = await api('/api/v1/income-categories', {
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { name: `${TEST_PREFIX}_RaceIncCat_${suffix}`, income_class: cls },
                });
                assert.equal(res.status, 201);
                const id = res.body.data.income_category.id;
                createdIncomeCategoryIds.push(id);
                raceMeta.incomeCategoryIds.push(id);
                return id;
            };

            // 1A) POST /incomes vs PATCH /income-categories/:id (POST locks FOR SHARE first -> PATCH blocks -> 409)
            {
                const catA = await mkIncCat('A', 'OTHER_REVENUE');
                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'post_income_before_insert',
                    matchCount: 0,
                    match: (sql) => /AS today_wib_date/.test(sql),
                    onEnter,
                    onRelease,
                };

                const pPost = api('/api/v1/incomes', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-1a-${randomUUID()}` },
                    body: {
                        category_id: catA,
                        transaction_date: todayWib,
                        amount: '10000.00',
                        payment_method: 'TUNAI',
                    },
                    signal: raceSignal(abortController),
                });

                await waitWithTimeout(onEnter.promise, 4000, 'POST /incomes entered');

                const pPatch = api(`/api/v1/income-categories/${catA}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, income_class: 'CAPITAL' },
                    signal: raceSignal(abortController),
                });

                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [rPost, rPatch] = await Promise.all([pPost, pPatch]);
                pauseConfig = null;
                assert.equal(rPost.status, 201);
                raceMeta.incomeIds.push(rPost.body.data.income.id);
                createdIncomeIds.push(rPost.body.data.income.id);
                assert.equal(rPatch.status, 409);
                assert.match(rPatch.body.message, /income_class/);
            }

            // 1B) PATCH /income-categories/:id vs POST /incomes (PATCH locks FOR UPDATE first -> POST blocks -> sees CAPITAL)
            {
                const catB = await mkIncCat('B', 'OTHER_REVENUE');
                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'patch_cat_after_for_update',
                    matchCount: 0,
                    match: (sql) => /SELECT EXISTS[\s\S]*FROM public\.incomes/.test(sql),
                    onEnter,
                    onRelease,
                };

                const pPatch = api(`/api/v1/income-categories/${catB}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, income_class: 'CAPITAL' },
                    signal: raceSignal(abortController),
                });

                await waitWithTimeout(onEnter.promise, 4000, 'PATCH income_categories locked');

                const pPost = api('/api/v1/incomes', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-1b-${randomUUID()}` },
                    body: {
                        category_id: catB,
                        transaction_date: todayWib,
                        amount: '25000.00',
                        payment_method: 'QRIS',
                    },
                    signal: raceSignal(abortController),
                });

                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [rPatch, rPost] = await Promise.all([pPatch, pPost]);
                pauseConfig = null;
                assert.equal(rPatch.status, 200);
                assert.equal(rPatch.body.data.income_category.income_class, 'CAPITAL');
                assert.equal(rPost.status, 201);
                raceMeta.incomeIds.push(rPost.body.data.income.id);
                createdIncomeIds.push(rPost.body.data.income.id);
                assert.equal(rPost.body.data.income.income_class, 'CAPITAL');
            }

            // 2) Double VOID paralel on incomes -> [200, 409]
            {
                const catV = await mkIncCat('Void', 'OTHER_REVENUE');
                const created = await api('/api/v1/incomes', {
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-2-init-${randomUUID()}` },
                    body: {
                        category_id: catV,
                        transaction_date: todayWib,
                        amount: '30000.00',
                        payment_method: 'TUNAI',
                    },
                });
                assert.equal(created.status, 201);
                const incId = created.body.data.income.id;
                createdIncomeIds.push(incId);
                raceMeta.incomeIds.push(incId);

                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'double_void_income',
                    matchCount: 0,
                    match: (sql) => /UPDATE public\.incomes[\s\S]*SET status = 'VOID'/.test(sql),
                    onEnter,
                    onRelease,
                };

                const p1 = api(`/api/v1/incomes/${incId}/void`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { version: 1, void_reason: 'VOID 1' },
                    signal: raceSignal(abortController),
                });
                await waitWithTimeout(onEnter.promise, 4000, 'VOID 1 locked income');

                const p2 = api(`/api/v1/incomes/${incId}/void`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { version: 1, void_reason: 'VOID 2' },
                    signal: raceSignal(abortController),
                });
                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [r1, r2] = await Promise.all([p1, p2]);
                pauseConfig = null;
                assert.equal(r1.status, 200);
                assert.equal(r2.status, 409);

                const { rows: [auditCount] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.audit_logs WHERE entity_id = $1 AND action = 'INCOME_VOIDED'`,
                    [incId]
                );
                assert.equal(auditCount.cnt, 1);
            }

            // 3A) VOID vs PATCH on incomes (VOID locks FOR UPDATE first -> PATCH blocks -> 409)
            {
                const catVp = await mkIncCat('VP', 'OTHER_REVENUE');
                const created = await api('/api/v1/incomes', {
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-3-init-${randomUUID()}` },
                    body: {
                        category_id: catVp,
                        transaction_date: todayWib,
                        amount: '40000.00',
                        payment_method: 'TUNAI',
                    },
                });
                assert.equal(created.status, 201);
                const incId = created.body.data.income.id;
                createdIncomeIds.push(incId);
                raceMeta.incomeIds.push(incId);

                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'void_vs_patch_income',
                    matchCount: 0,
                    match: (sql) => /UPDATE public\.incomes[\s\S]*SET status = 'VOID'/.test(sql),
                    onEnter,
                    onRelease,
                };

                const pVoid = api(`/api/v1/incomes/${incId}/void`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { version: 1, void_reason: 'Batalkan' },
                    signal: raceSignal(abortController),
                });
                await waitWithTimeout(onEnter.promise, 4000, 'VOID locked income');

                const pPatch = api(`/api/v1/incomes/${incId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, reason: 'Ubah nominal', amount: '45000.00' },
                    signal: raceSignal(abortController),
                });
                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [rVoid, rPatch] = await Promise.all([pVoid, pPatch]);
                pauseConfig = null;
                assert.equal(rVoid.status, 200);
                assert.equal(rPatch.status, 409);
                assert.match(rPatch.body.message, /sudah berstatus VOID/i);
            }

            // 3B) PATCH vs VOID on incomes (PATCH locks FOR UPDATE first -> VOID blocks -> 409 stale version)
            {
                const catPv = await mkIncCat('PV', 'OTHER_REVENUE');
                const created = await api('/api/v1/incomes', {
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-3b-init-${randomUUID()}` },
                    body: {
                        category_id: catPv,
                        transaction_date: todayWib,
                        amount: '42000.00',
                        payment_method: 'TUNAI',
                    },
                });
                assert.equal(created.status, 201);
                const incId = created.body.data.income.id;
                createdIncomeIds.push(incId);
                raceMeta.incomeIds.push(incId);

                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'patch_vs_void_income',
                    matchCount: 0,
                    match: (sql) => /UPDATE public\.incomes[\s\S]*SET category_id = \$1/.test(sql),
                    onEnter,
                    onRelease,
                };

                const pPatch = api(`/api/v1/incomes/${incId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, reason: 'Koreksi sebelum VOID', amount: '48000.00' },
                    signal: raceSignal(abortController),
                });
                await waitWithTimeout(onEnter.promise, 4000, 'PATCH locked income');

                const pVoid = api(`/api/v1/incomes/${incId}/void`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { version: 1, void_reason: 'VOID kalah race' },
                    signal: raceSignal(abortController),
                });
                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [rPatch, rVoid] = await Promise.all([pPatch, pVoid]);
                pauseConfig = null;
                assert.equal(rPatch.status, 200);
                assert.equal(rPatch.body.data.income.version, 2);
                assert.equal(rVoid.status, 409);
                assert.match(rVoid.body.message, /berubah oleh proses lain/i);

                const { rows: [voidAuditRow] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.audit_logs WHERE entity_id = $1 AND action = 'INCOME_VOIDED'`,
                    [incId]
                );
                assert.equal(voidAuditRow.cnt, 0);
            }

            // 4) Double VOID paralel on expenses -> [200, 409]
            {
                const expCatRes = await api('/api/v1/expense-categories', {
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { name: `${TEST_PREFIX}_RaceExpCat`, report_treatment: 'OPERATING_EXPENSE' },
                });
                assert.equal(expCatRes.status, 201);
                const expCatId = expCatRes.body.data.expense_category.id;
                createdExpenseCategoryIds.push(expCatId);
                raceMeta.expenseCategoryIds.push(expCatId);

                const created = await api('/api/v1/expenses', {
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-4-init-${randomUUID()}` },
                    body: {
                        category_id: expCatId,
                        transaction_date: todayWib,
                        amount: '70000.00',
                        payment_method: 'TRANSFER',
                    },
                });
                assert.equal(created.status, 201);
                const expId = created.body.data.expense.id;
                createdExpenseIds.push(expId);
                raceMeta.expenseIds.push(expId);

                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'double_void_expense',
                    matchCount: 0,
                    match: (sql) => /UPDATE public\.expenses[\s\S]*SET status = 'VOID'/.test(sql),
                    onEnter,
                    onRelease,
                };

                const p1 = api(`/api/v1/expenses/${expId}/void`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { version: 1, void_reason: 'VOID Exp 1' },
                    signal: raceSignal(abortController),
                });
                await waitWithTimeout(onEnter.promise, 4000, 'VOID 1 locked expense');

                const p2 = api(`/api/v1/expenses/${expId}/void`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { version: 1, void_reason: 'VOID Exp 2' },
                    signal: raceSignal(abortController),
                });
                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [r1, r2] = await Promise.all([p1, p2]);
                pauseConfig = null;
                assert.equal(r1.status, 200);
                assert.equal(r2.status, 409);

                const { rows: [auditCount] } = await pool.query(
                    `SELECT count(*)::int AS cnt FROM public.audit_logs WHERE entity_id = $1 AND action = 'EXPENSE_VOIDED'`,
                    [expId]
                );
                assert.equal(auditCount.cnt, 1);

                // 5) Cross-module race: POST /expenses (branch_id) vs PATCH /consignment-branches/:id (reparent)
                const p1Res = await api('/api/v1/consignment-partners', {
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { name: `${TEST_PREFIX}_RaceP1` },
                });
                assert.equal(p1Res.status, 201);
                const partner1 = p1Res.body.data.partner.id;
                createdPartnerIds.push(partner1);
                raceMeta.partnerIds.push(partner1);

                const p2Res = await api('/api/v1/consignment-partners', {
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { name: `${TEST_PREFIX}_RaceP2` },
                });
                assert.equal(p2Res.status, 201);
                const partner2 = p2Res.body.data.partner.id;
                createdPartnerIds.push(partner2);
                raceMeta.partnerIds.push(partner2);

                const bRes = await api('/api/v1/consignment-branches', {
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { partner_id: partner1, name: `${TEST_PREFIX}_RaceBranch` },
                });
                assert.equal(bRes.status, 201);
                const branchId = bRes.body.data.branch.id;
                createdBranchIds.push(branchId);
                raceMeta.branchIds.push(branchId);

                const onEnter5 = createDeferred();
                const onRelease5 = createDeferred();
                pauseConfig = {
                    label: 'post_expense_holds_branch_for_share',
                    matchCount: 0,
                    match: (sql) => /FROM public\.expense_categories[\s\S]*FOR SHARE/.test(sql),
                    onEnter: onEnter5,
                    onRelease: onRelease5,
                };

                const pPostExp = api('/api/v1/expenses', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-5-${randomUUID()}` },
                    body: {
                        category_id: expCatId,
                        transaction_date: todayWib,
                        amount: '55000.00',
                        payment_method: 'TUNAI',
                        branch_id: branchId,
                    },
                    signal: raceSignal(abortController),
                });
                await waitWithTimeout(onEnter5.promise, 4000, 'POST /expenses locked branch FOR SHARE');

                const pReparent = api(`/api/v1/consignment-branches/${branchId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, partner_id: partner2 },
                    signal: raceSignal(abortController),
                });
                await waitForBlockedBackend(raceAppName);
                onRelease5.resolve();

                const [rPostExp, rReparent] = await Promise.all([pPostExp, pReparent]);
                pauseConfig = null;
                assert.equal(rPostExp.status, 201);
                raceMeta.expenseIds.push(rPostExp.body.data.expense.id);
                createdExpenseIds.push(rPostExp.body.data.expense.id);
                assert.equal(rReparent.status, 409);
                assert.match(rReparent.body.message, /transaksi keuangan/i);

                // 5B) Reverse cross-module race: PATCH /consignment-branches/:id (reparent) holds FOR UPDATE first -> POST /expenses blocks -> sees partner2
                const b2Res = await api('/api/v1/consignment-branches', {
                    method: 'POST',
                    cookie: owner.cookie,
                    body: { partner_id: partner1, name: `${TEST_PREFIX}_RaceBranchReverse` },
                });
                assert.equal(b2Res.status, 201);
                const branchId2 = b2Res.body.data.branch.id;
                createdBranchIds.push(branchId2);
                raceMeta.branchIds.push(branchId2);

                const onEnter5b = createDeferred();
                const onRelease5b = createDeferred();
                pauseConfig = {
                    label: 'reparent_branch_holds_for_update',
                    matchCount: 0,
                    match: (sql) => /UPDATE public\.consignment_branches[\s\S]*SET partner_id = \$1/.test(sql),
                    onEnter: onEnter5b,
                    onRelease: onRelease5b,
                };

                const pReparent2 = api(`/api/v1/consignment-branches/${branchId2}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, partner_id: partner2 },
                    signal: raceSignal(abortController),
                });
                await waitWithTimeout(onEnter5b.promise, 4000, 'PATCH branch locked FOR UPDATE');

                const pPostExp2 = api('/api/v1/expenses', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    headers: { 'Idempotency-Key': `race-5b-${randomUUID()}` },
                    body: {
                        category_id: expCatId,
                        transaction_date: todayWib,
                        amount: '65000.00',
                        payment_method: 'TUNAI',
                        branch_id: branchId2,
                    },
                    signal: raceSignal(abortController),
                });
                await waitForBlockedBackend(raceAppName);
                onRelease5b.resolve();

                const [rReparent2, rPostExp2] = await Promise.all([pReparent2, pPostExp2]);
                pauseConfig = null;
                assert.equal(rReparent2.status, 200);
                assert.equal(rReparent2.body.data.branch.partner_id, partner2);
                assert.equal(rPostExp2.status, 201);
                raceMeta.expenseIds.push(rPostExp2.body.data.expense.id);
                createdExpenseIds.push(rPostExp2.body.data.expense.id);
                assert.equal(rPostExp2.body.data.expense.partner_id, partner2);
            }
        } catch (err) {
            testError = err;
            throw err;
        } finally {
            const activePause = pauseConfig;
            pauseConfig = null;
            if (activePause && activePause.onRelease) {
                activePause.onRelease.resolve();
            }
            abortController.abort();

            let cleanupError = null;
            try {
                await closeServer(raceServer);
            } catch (err) {
                cleanupError = cleanupError || err;
            }
            try {
                await waitWithTimeout(racePool.end(), 5000, 'penutupan racePool');
            } catch (err) {
                cleanupError = cleanupError || err;
            }
            try {
                await confirmTerminateRaceBackends(raceAppName);
            } catch (err) {
                unconfirmedRaceUsers.set(owner.id, raceAppName);
                for (const id of raceMeta.incomeCategoryIds) unconfirmedRaceIncomeCategories.add(id);
                for (const id of raceMeta.expenseCategoryIds) unconfirmedRaceExpenseCategories.add(id);
                for (const id of raceMeta.incomeIds) unconfirmedRaceIncomes.add(id);
                for (const id of raceMeta.expenseIds) unconfirmedRaceExpenses.add(id);
                for (const id of raceMeta.partnerIds) unconfirmedRacePartners.add(id);
                for (const id of raceMeta.branchIds) unconfirmedRaceBranches.add(id);
                cleanupError = cleanupError || err;
            }
            if (cleanupError && !testError) {
                throw cleanupError;
            }
        }
    });
});
