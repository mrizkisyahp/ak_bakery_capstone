const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { SNACKBOX_VERSION_BASIS, createSnackboxService } = require('../../src/services/snackbox.service');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_snackbox_${Date.now()}`;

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
        throw new Error(`Terminasi backend PostgreSQL belum terkonfirmasi untuk PID: ${unconfirmed.join(', ')}`);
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
        throw new Error(`Masih ada ${remainingRow.remaining} backend race (${applicationName}) aktif di PostgreSQL`);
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

describe('Integration: Slice 7 (Snackboxes, Atomik Versioning, Resolver WIB & D2 RBAC)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;
    const createdUserIds = new Set();
    const createdCategoryIds = new Set();
    const createdProductIds = new Set();
    const createdSnackboxIds = new Set();
    const unconfirmedRaceUsers = new Map();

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
            [id, `User ${suffix}`, username, email, dummyHash, '08123456789', 'Jl. Melati No. 7', role, isActive]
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

    async function seedCatalogProducts(actorId) {
        const { rows: [cat] } = await pool.query(
            'INSERT INTO public.product_categories (name) VALUES ($1) RETURNING id',
            [`${TEST_PREFIX}_cat_${randomUUID().slice(0, 8)}`]
        );
        createdCategoryIds.add(cat.id);

        const p1Id = randomUUID();
        const p2Id = randomUUID();
        const pInactiveId = randomUUID();

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('app.current_actor_id', $1, true)", [actorId]);
            await client.query(
                `INSERT INTO public.products (id, product_category_id, name, retail_price, hpp, is_active, can_sell_individually)
                 VALUES
                    ($1, $2, $3, 12000.50, 5000.25, true, true),
                    ($4, $2, $5, 8000.00,  3500.10, true, false),
                    ($6, $2, $7, 9000.00,  4000.00, false, true)`,
                [
                    p1Id, cat.id, `${TEST_PREFIX} Roti A`,
                    p2Id, `${TEST_PREFIX} Air Mineral B`,
                    pInactiveId, `${TEST_PREFIX} Nonaktif C`,
                ]
            );
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }

        createdProductIds.add(p1Id);
        createdProductIds.add(p2Id);
        createdProductIds.add(pInactiveId);

        return { catId: cat.id, p1Id, p2Id, pInactiveId };
    }

    async function cleanupFixtures(userIds, snackboxIds, productIds, categoryIds) {
        if (snackboxIds.length > 0) {
            await pool.query(
                `DELETE FROM public.snackbox_version_items
                 WHERE snackbox_version_id IN (
                     SELECT id FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])
                 )`,
                [snackboxIds]
            );
            await pool.query('DELETE FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])', [snackboxIds]);
            await pool.query('DELETE FROM public.snackbox_items WHERE snackbox_id = ANY($1::uuid[])', [snackboxIds]);
            await pool.query('DELETE FROM public.snackboxes WHERE id = ANY($1::uuid[])', [snackboxIds]);
        }

        if (productIds.length > 0 || categoryIds.length > 0) {
            await pool.query(
                `DELETE FROM public.product_price_histories
                 WHERE product_id = ANY($1::uuid[])
                    OR product_id IN (SELECT id FROM public.products WHERE product_category_id = ANY($2::uuid[]))`,
                [productIds, categoryIds]
            );
            await pool.query(
                `DELETE FROM public.products
                 WHERE id = ANY($1::uuid[]) OR product_category_id = ANY($2::uuid[])`,
                [productIds, categoryIds]
            );
        }

        if (categoryIds.length > 0) {
            await pool.query('DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])', [categoryIds]);
        }

        if (userIds.length > 0) {
            await pool.query('DELETE FROM public.audit_logs WHERE actor_id = ANY($1::uuid[])', [userIds]);
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [userIds]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [userIds]);
        }
    }

    before(async () => {
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
        dummyHash = await hashPassword('SnackboxTest123!');
    });

    afterEach(async () => {
        const userIds = [...createdUserIds].filter((id) => !unconfirmedRaceUsers.has(id));
        const snackboxIds = [...createdSnackboxIds];
        const productIds = [...createdProductIds];
        const categoryIds = [...createdCategoryIds];

        await cleanupFixtures(userIds, snackboxIds, productIds, categoryIds);

        for (const id of userIds) createdUserIds.delete(id);
        for (const id of snackboxIds) createdSnackboxIds.delete(id);
        for (const id of productIds) createdProductIds.delete(id);
        for (const id of categoryIds) createdCategoryIds.delete(id);
    });

    after(async () => {
        if (unconfirmedRaceUsers.size > 0) {
            const firstErr = [...unconfirmedRaceUsers.values()][0];
            await closeServerFn?.();
            throw firstErr;
        }
        await closeServerFn?.();
    });

    it('Create snackbox (termasuk komponen can_sell_individually=false), hitung harga saran & HPP eksak, versioning hanya saat packaging_cost/komposisi berubah, serta atomisitas rollback', async () => {
        const owner = await createTestUser({ suffix: 'sb_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const { p1Id, p2Id, pInactiveId } = await seedCatalogProducts(owner.id);

        // CSRF Origin salah -> 403
        const badOriginRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'https://evil.example',
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: 'Blocked',
                packaging_cost: 2000,
                items: [{ product_id: p1Id, quantity: 1 }],
            }),
        });
        assert.equal(badOriginRes.status, 403);

        // Tolak komponen nonaktif (400) & komponen tidak ada (404) & duplikat product_id (400)
        const inactiveCompRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: 'Invalid Comp',
                packaging_cost: 2000,
                items: [{ product_id: pInactiveId, quantity: 1 }],
            }),
        });
        assert.equal(inactiveCompRes.status, 400);

        const missingCompRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: 'Missing Comp',
                packaging_cost: 2000,
                items: [{ product_id: randomUUID(), quantity: 1 }],
            }),
        });
        assert.equal(missingCompRes.status, 404);

        const dupCompRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: 'Dup Comp',
                packaging_cost: 2000,
                items: [
                    { product_id: p1Id, quantity: 1 },
                    { product_id: p1Id, quantity: 2 },
                ],
            }),
        });
        assert.equal(dupCompRes.status, 400);

        // Create sukses (p2 memiliki can_sell_individually=false, harus diizinkan)
        // Harga saran = (2 * 12000.50) + (1 * 8000.00) = 32001.00
        // Estimasi HPP = 2500.50 + (2 * 5000.25) + (1 * 3500.10) = 16001.10
        const createRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Paket Sarapan`,
                packaging_cost: 2500.5,
                description: 'Paket roti dan air mineral',
                items: [
                    { product_id: p1Id, quantity: 2 },
                    { product_id: p2Id, quantity: 1 },
                ],
            }),
        });
        assert.equal(createRes.status, 201);
        const sb = (await createRes.json()).data.snackbox;
        createdSnackboxIds.add(sb.id);
        assert.equal(createRes.headers.get('cache-control'), 'no-store');
        assert.equal(sb.version, 1);
        assert.equal(sb.packaging_cost, '2500.50');
        assert.equal(sb.suggested_retail_price, '32001.00');
        assert.equal(sb.estimated_hpp, '16001.10');
        assert.equal(sb.is_sellable, true);
        assert.equal(sb.items.length, 2);

        const { rows: versionsAfterCreate } = await pool.query(
            'SELECT id, packaging_cost FROM public.snackbox_versions WHERE snackbox_id = $1',
            [sb.id]
        );
        assert.equal(versionsAfterCreate.length, 1);

        // Update non-versioned fields + items order berbeda tapi komposisi sama + packaging_cost numerik sama -> 0 versi baru
        const noOpVersionRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Paket Sarapan Spesial`,
                packaging_cost: 2500.5,
                is_published: true,
                items: [
                    { product_id: p2Id, quantity: 1 },
                    { product_id: p1Id, quantity: 2 },
                ],
                version: 1,
            }),
        });
        assert.equal(noOpVersionRes.status, 200);
        assert.equal((await noOpVersionRes.json()).data.snackbox.version, 2);

        const { rows: versionsAfterNoOp } = await pool.query(
            'SELECT id FROM public.snackbox_versions WHERE snackbox_id = $1',
            [sb.id]
        );
        assert.equal(versionsAfterNoOp.length, 1);

        // Update packaging_cost saja -> +1 versi dengan items existing disalin
        const pkgChangeRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ packaging_cost: 3000, version: 2 }),
        });
        assert.equal(pkgChangeRes.status, 200);

        // Update items -> +1 versi + sinkronkan snackbox_items
        const itemsChangeRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                items: [{ product_id: p1Id, quantity: 3 }],
                version: 3,
            }),
        });
        assert.equal(itemsChangeRes.status, 200);
        const updatedSb = (await itemsChangeRes.json()).data.snackbox;
        assert.equal(updatedSb.items.length, 1);
        assert.equal(updatedSb.items[0].quantity, 3);
        assert.equal(updatedSb.suggested_retail_price, '36001.50');
        assert.equal(updatedSb.estimated_hpp, '18000.75');

        const { rows: allVersions } = await pool.query(
            `SELECT id, packaging_cost
             FROM public.snackbox_versions
             WHERE snackbox_id = $1
             ORDER BY effective_at ASC`,
            [sb.id]
        );
        assert.equal(allVersions.length, 3);

        // Atomicity rollback saat audit_logs gagal pada createSnackbox
        const failingService = createSnackboxService({
            db: { query: (t, p) => pool.query(t, p), pool },
            auditService: {
                recordAuditLog: async () => {
                    throw new Error('Simulasi gagal audit snackbox');
                },
            },
        });
        const rollbackName = `${TEST_PREFIX} Rollback Atomik`;
        await assert.rejects(
            () =>
                failingService.createSnackbox({
                    actorId: owner.id,
                    actorSessionId: ownerSession.sessionId,
                    data: {
                        name: rollbackName,
                        packaging_cost: 1500,
                        items: [{ product_id: p1Id, quantity: 1 }],
                    },
                }),
            /Simulasi gagal audit snackbox/
        );
        const { rows: rolledBackRows } = await pool.query(
            'SELECT id FROM public.snackboxes WHERE name = $1',
            [rollbackName]
        );
        assert.equal(rolledBackRows.length, 0);
    });

    it('D2 RBAC & sellability guard: ADMIN tidak menerima packaging_cost/estimated_hpp/hpp, pre-validation 403, SPG 403, dan deteksi komponen nonaktif', async () => {
        const owner = await createTestUser({ suffix: 'd2_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'd2_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'd2_spg', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        const { p1Id, p2Id } = await seedCatalogProducts(owner.id);

        const createRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Paket D2`,
                packaging_cost: 2000,
                items: [
                    { product_id: p1Id, quantity: 1 },
                    { product_id: p2Id, quantity: 1 },
                ],
            }),
        });
        assert.equal(createRes.status, 201);
        const sb = (await createRes.json()).data.snackbox;
        createdSnackboxIds.add(sb.id);

        // SPG ditolak 403
        const spgRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            headers: { Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgRes.status, 403);

        // ADMIN GET list & detail: tidak ada packaging_cost, estimated_hpp, maupun hpp item
        const adminListRes = await fetch(`${baseUrl}/api/v1/snackboxes?search=${encodeURIComponent(TEST_PREFIX)}`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminListRes.status, 200);
        const adminItem = (await adminListRes.json()).data.snackboxes.find((s) => s.id === sb.id);
        assert.ok(adminItem);
        assert.equal('packaging_cost' in adminItem, false);
        assert.equal('estimated_hpp' in adminItem, false);
        assert.equal('hpp' in adminItem.items[0], false);
        assert.equal(adminItem.suggested_retail_price, '20000.50');

        const adminDetailRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminDetailRes.status, 200);
        const adminDetail = (await adminDetailRes.json()).data.snackbox;
        assert.equal('packaging_cost' in adminDetail, false);
        assert.equal('estimated_hpp' in adminDetail, false);

        // ADMIN ditolak sort_by=packaging_cost (400), POST (403), GET /:id/versions (403)
        const sortCostRes = await fetch(`${baseUrl}/api/v1/snackboxes?sort_by=packaging_cost`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(sortCostRes.status, 400);

        const adminPostRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({
                name: 'Blocked',
                packaging_cost: 1000,
                items: [{ product_id: p1Id, quantity: 1 }],
            }),
        });
        assert.equal(adminPostRes.status, 403);

        const adminVerRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}/versions`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminVerRes.status, 403);

        // ADMIN PATCH field master (termasuk payload invalid / tanpa version) -> 403 pre-validation
        for (const payload of [
            { packaging_cost: -1 },
            { packaging_cost: 5000, version: 1 },
            { name: 'Palsu', version: 1 },
            { is_active: false, version: 1 },
            { items: [{ product_id: p1Id, quantity: 5 }], version: 1 },
        ]) {
            const forbiddenRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: adminSession.cookieHeader,
                },
                body: JSON.stringify(payload),
            });
            assert.equal(forbiddenRes.status, 403);
        }

        // ADMIN PATCH CMS fields -> 200, 0 versi baru, audit SNACKBOX_CMS_UPDATED tanpa packaging_cost
        const adminCmsRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({
                description: 'Deskripsi CMS resmi',
                is_published: true,
                version: 1,
            }),
        });
        assert.equal(adminCmsRes.status, 200);
        const cmsBody = (await adminCmsRes.json()).data.snackbox;
        assert.equal('packaging_cost' in cmsBody, false);
        assert.equal(cmsBody.version, 2);
        assert.equal(cmsBody.is_published, true);

        const { rows: verAfterCms } = await pool.query(
            'SELECT id FROM public.snackbox_versions WHERE snackbox_id = $1',
            [sb.id]
        );
        assert.equal(verAfterCms.length, 1);

        // Deaktifkan salah satu komponen via API products -> snackbox menjadi tidak layak jual (is_sellable=false)
        const disableProdRes = await fetch(`${baseUrl}/api/v1/products/${p2Id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ is_active: false, version: 1 }),
        });
        assert.equal(disableProdRes.status, 200);

        const detailAfterDisable = await fetch(`${baseUrl}/api/v1/snackboxes/${sb.id}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        const sbAfterDisable = (await detailAfterDisable.json()).data.snackbox;
        assert.equal(sbAfterDisable.is_sellable, false);

        const svc = createSnackboxService({ db: pool });
        await assert.rejects(
            () => svc.assertSnackboxSellable(pool, { snackboxId: sb.id }),
            (err) => err.statusCode === 400
        );
    });

    it('Race concurrency PostgreSQL: 2 PATCH paralel dengan version sama pada snackbox hanya meloloskan 1 (200) dan 1 konflik (409)', async () => {
        const owner = await createTestUser({ suffix: 'race_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const { p1Id } = await seedCatalogProducts(owner.id);

        const createRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Race Box`,
                packaging_cost: 2000,
                items: [{ product_id: p1Id, quantity: 1 }],
            }),
        });
        assert.equal(createRes.status, 201);
        const sb = (await createRes.json()).data.snackbox;
        createdSnackboxIds.add(sb.id);

        const raceAppName = `ak_bakery_sb_race_${Date.now()}`;
        const racePool = createRacePool(raceAppName);
        const abortController = new AbortController();
        const requests = [];
        let raceServer;

        const firstLocked = createDeferred();
        const releaseFirst = createDeferred();
        let holdLockUsed = false;

        const racePoolWrapper = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const realClient = await racePool.connect();
                    let heldFirstLock = false;
                    return {
                        query: async (sql, params) => {
                            const result = await realClient.query(sql, params);
                            if (
                                !holdLockUsed &&
                                typeof sql === 'string' &&
                                sql.includes('FROM public.snackboxes') &&
                                sql.includes('FOR UPDATE')
                            ) {
                                holdLockUsed = true;
                                heldFirstLock = true;
                                firstLocked.resolve();
                                await waitWithTimeout(releaseFirst.promise, 4000, 'releaseFirst');
                            }
                            return result;
                        },
                        release: (err) => {
                            if (heldFirstLock) {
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
            unconfirmedRaceUsers.set(owner.id, new Error('Race snackbox belum selesai'));

            const req1 = fetch(`${raceBaseUrl}/api/v1/snackboxes/${sb.id}`, {
                method: 'PATCH',
                signal: raceSignal(abortController, 5000),
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ packaging_cost: 3000, version: 1 }),
            });
            requests.push(req1);

            await waitWithTimeout(firstLocked.promise, 4000, 'req1 memegang lock FOR UPDATE');

            const req2 = fetch(`${raceBaseUrl}/api/v1/snackboxes/${sb.id}`, {
                method: 'PATCH',
                signal: raceSignal(abortController, 5000),
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ packaging_cost: 4000, version: 1 }),
            });
            requests.push(req2);

            await waitForBlockedBackend(raceAppName, 4000);
            releaseFirst.resolve();

            const [res1, res2] = await Promise.all([req1, req2]);
            assert.deepEqual([res1.status, res2.status].sort(), [200, 409]);

            const { rows: versions } = await pool.query(
                'SELECT packaging_cost FROM public.snackbox_versions WHERE snackbox_id = $1',
                [sb.id]
            );
            assert.equal(versions.length, 2);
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
                }
            }
        }
    });

    it('Resolver versi historis snackbox lintas midnight WIB (HISTORY_DATE & INITIAL_FALLBACK) serta endpoint GET /:id/versions', async () => {
        const owner = await createTestUser({ suffix: 'ver_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const { p1Id, p2Id } = await seedCatalogProducts(owner.id);

        const createRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Hist Box`,
                packaging_cost: 2000,
                items: [{ product_id: p1Id, quantity: 1 }],
            }),
        });
        assert.equal(createRes.status, 201);
        const sb = (await createRes.json()).data.snackbox;
        createdSnackboxIds.add(sb.id);

        // Siapkan timestamp versi terkontrol lintas midnight WIB
        await pool.query(
            `DELETE FROM public.snackbox_version_items
             WHERE snackbox_version_id IN (SELECT id FROM public.snackbox_versions WHERE snackbox_id = $1)`,
            [sb.id]
        );
        await pool.query('DELETE FROM public.snackbox_versions WHERE snackbox_id = $1', [sb.id]);

        const v1Id = randomUUID();
        const v2Id = randomUUID();
        const v3Id = randomUUID();

        await pool.query(
            `INSERT INTO public.snackbox_versions (id, snackbox_id, packaging_cost, effective_at, changed_by)
             VALUES
                ($1, $2, 1500.00, '2026-05-10T08:00:00+07:00', $3),
                ($4, $2, 2000.00, '2026-05-10T23:59:59+07:00', $3),
                ($5, $2, 2500.00, '2026-05-11T00:00:00+07:00', $3)`,
            [v1Id, sb.id, owner.id, v2Id, v3Id]
        );
        await pool.query(
            `INSERT INTO public.snackbox_version_items (snackbox_version_id, product_id, quantity)
             VALUES
                ($1, $4, 1),
                ($2, $4, 2),
                ($3, $4, 2),
                ($3, $5, 1)`,
            [v1Id, v2Id, v3Id, p1Id, p2Id]
        );

        const sbService = createSnackboxService({ db: pool });

        const may10 = await sbService.resolveSnackboxVersionForDate(pool, {
            snackboxId: sb.id,
            businessDate: '2026-05-10',
        });
        assert.equal(may10.snackbox_version_id, v2Id);
        assert.equal(may10.packaging_cost, '2000.00');
        assert.equal(may10.version_basis, SNACKBOX_VERSION_BASIS.HISTORY_DATE);
        assert.equal(may10.items.length, 1);
        assert.equal(may10.items[0].quantity, 2);

        const may11 = await sbService.resolveSnackboxVersionForDate(pool, {
            snackboxId: sb.id,
            businessDate: '2026-05-11',
        });
        assert.equal(may11.snackbox_version_id, v3Id);
        assert.equal(may11.items.length, 2);

        const may09 = await sbService.resolveSnackboxVersionForDate(pool, {
            snackboxId: sb.id,
            businessDate: '2026-05-09',
        });
        assert.equal(may09.snackbox_version_id, v1Id);
        assert.equal(may09.version_basis, SNACKBOX_VERSION_BASIS.INITIAL_FALLBACK);

        const httpVersionsRes = await fetch(
            `${baseUrl}/api/v1/snackboxes/${sb.id}/versions?from_date=2026-05-10&to_date=2026-05-10&sort_order=asc`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(httpVersionsRes.status, 200);
        const versionsBody = await httpVersionsRes.json();
        assert.equal(versionsBody.data.versions.length, 2);
        assert.deepEqual(
            versionsBody.data.versions.map((v) => v.id),
            [v1Id, v2Id]
        );
        assert.equal(versionsBody.data.versions[0].changed_by_username, owner.username);
    });
});
