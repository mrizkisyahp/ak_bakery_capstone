const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { createProductService } = require('../../src/services/product.service');
const { HPP_BASIS, createPriceHistoryService } = require('../../src/services/priceHistory.service');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_catalog_${Date.now()}`;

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

describe('Integration: Slice 6 (Product Categories, Products, Price Histories Trigger & D2 RBAC)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;
    const createdUserIds = new Set();
    const createdCategoryIds = new Set();
    const createdProductIds = new Set();
    const unconfirmedRaceUsers = new Map();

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
                'Jl. Mawar No. 1',
                role,
                isActive,
                mustChangePassword,
            ]
        );
        createdUserIds.add(id);
        return { id, username, email, role };
    }

    async function insertActiveSession(userId, targetPool = pool) {
        const rawToken = generateToken();
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
        const cookieName = loadAuthConfig().sessionCookieName;

        const { rows: [session] } = await targetPool.query(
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

    async function cleanupCatalogFixtures(userIds, categoryIds, productIds) {
        if (productIds.length > 0 || categoryIds.length > 0) {
            await pool.query(
                `DELETE FROM public.product_price_histories
                 WHERE product_id = ANY($1::uuid[])
                    OR product_id IN (
                        SELECT id FROM public.products WHERE product_category_id = ANY($2::uuid[])
                    )`,
                [productIds, categoryIds]
            );
            await pool.query(
                `DELETE FROM public.products
                 WHERE id = ANY($1::uuid[])
                    OR product_category_id = ANY($2::uuid[])`,
                [productIds, categoryIds]
            );
        }

        if (categoryIds.length > 0) {
            await pool.query(
                'DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])',
                [categoryIds]
            );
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
        dummyHash = await hashPassword('CatalogTest123!');
    });

    afterEach(async () => {
        const userIds = [...createdUserIds].filter((id) => !unconfirmedRaceUsers.has(id));
        const categoryIds = [...createdCategoryIds];
        const productIds = [...createdProductIds];

        await cleanupCatalogFixtures(userIds, categoryIds, productIds);

        for (const id of userIds) createdUserIds.delete(id);
        for (const id of categoryIds) createdCategoryIds.delete(id);
        for (const id of productIds) createdProductIds.delete(id);
    });

    after(async () => {
        if (unconfirmedRaceUsers.size > 0) {
            const firstErr = [...unconfirmedRaceUsers.values()][0];
            await closeServerFn?.();
            throw firstErr;
        }
        await closeServerFn?.();
    });

    it('CRUD product_categories: no-store, duplikat case-insensitive 409, version conflict 409, FK RESTRICT 409, dan RBAC', async () => {
        const owner = await createTestUser({ suffix: 'cat_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'cat_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'cat_spg', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        // Unauthenticated 401
        const unauthRes = await fetch(`${baseUrl}/api/v1/product-categories`);
        assert.equal(unauthRes.status, 401);
        assert.equal(unauthRes.headers.get('cache-control'), 'no-store');

        // SPG ditolak 403
        const spgRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            headers: { Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgRes.status, 403);

        // ADMIN boleh baca list & detail, ditolak create/update/delete
        const adminPostRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX}_Denied` }),
        });
        assert.equal(adminPostRes.status, 403);

        // SUPERADMIN create kategori
        const catName = `${TEST_PREFIX} Roti Manis`;
        const createRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: catName }),
        });
        assert.equal(createRes.status, 201);
        const createBody = await createRes.json();
        const cat1 = createBody.data.category;
        createdCategoryIds.add(cat1.id);
        assert.equal(createRes.headers.get('cache-control'), 'no-store');
        assert.equal(cat1.version, 1);
        assert.equal(cat1.is_active, true);

        // CSRF Origin invalid / missing pada mutasi -> 403
        const csrfMissingRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} NoOrigin` }),
        });
        assert.equal(csrfMissingRes.status, 403);

        const csrfBadProductRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'https://evil.example',
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: cat1.id,
                name: `${TEST_PREFIX} Evil`,
                retail_price: 1000,
                hpp: 500,
            }),
        });
        assert.equal(csrfBadProductRes.status, 403);

        // ADMIN boleh GET list & detail kategori, ditolak 403 PATCH/DELETE kategori
        const adminListCatRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminListCatRes.status, 200);

        const adminGetRes = await fetch(`${baseUrl}/api/v1/product-categories/${cat1.id}`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminGetRes.status, 200);

        const adminPatchCatRes = await fetch(`${baseUrl}/api/v1/product-categories/${cat1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Blocked`, version: 1 }),
        });
        assert.equal(adminPatchCatRes.status, 403);

        const adminDeleteCatRes = await fetch(`${baseUrl}/api/v1/product-categories/${cat1.id}`, {
            method: 'DELETE',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminDeleteCatRes.status, 403);

        // Duplikat case-insensitive -> 409
        const dupRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: catName.toLowerCase() }),
        });
        assert.equal(dupRes.status, 409);

        // PATCH sukses + version bump
        const patchRes = await fetch(`${baseUrl}/api/v1/product-categories/${cat1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${catName} Baru`, version: 1 }),
        });
        assert.equal(patchRes.status, 200);
        const patchBody = await patchRes.json();
        assert.equal(patchBody.data.category.version, 2);

        // Stale version -> 409
        const staleRes = await fetch(`${baseUrl}/api/v1/product-categories/${cat1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${catName} Stale`, version: 1 }),
        });
        assert.equal(staleRes.status, 409);

        // Kategori belum dipakai -> DELETE 200
        const unusedRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Sementara` }),
        });
        const unusedBody = await unusedRes.json();
        const unusedId = unusedBody.data.category.id;
        createdCategoryIds.add(unusedId);

        const deleteUnusedRes = await fetch(`${baseUrl}/api/v1/product-categories/${unusedId}`, {
            method: 'DELETE',
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
        });
        assert.equal(deleteUnusedRes.status, 200);

        // Kategori yang sudah dipakai produk -> DELETE ditolak 409 (ON DELETE RESTRICT)
        const prodRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: cat1.id,
                name: `${TEST_PREFIX} Roti Cokelat`,
                retail_price: 15000,
                hpp: 7000,
            }),
        });
        assert.equal(prodRes.status, 201);
        const prodBody = await prodRes.json();
        createdProductIds.add(prodBody.data.product.id);

        const deleteUsedRes = await fetch(`${baseUrl}/api/v1/product-categories/${cat1.id}`, {
            method: 'DELETE',
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
        });
        assert.equal(deleteUsedRes.status, 409);
    });

    it('Trigger product_price_histories: INSERT awal, hanya append saat retail_price/hpp berubah, wajib actor context, dan rollback atomik', async () => {
        const owner = await createTestUser({ suffix: 'trig_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const catRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Trigger Cat` }),
        });
        const catId = (await catRes.json()).data.category.id;
        createdCategoryIds.add(catId);

        // Create produk -> tepat 1 histori awal
        const createRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: catId,
                name: `${TEST_PREFIX} Croissant`,
                retail_price: 25000,
                hpp: 12000,
            }),
        });
        assert.equal(createRes.status, 201);
        const product = (await createRes.json()).data.product;
        createdProductIds.add(product.id);
        assert.equal(product.retail_price, '25000.00');
        assert.equal(product.hpp, '12000.00');

        const { rows: histAfterCreate } = await pool.query(
            'SELECT retail_price, hpp, changed_by FROM public.product_price_histories WHERE product_id = $1 ORDER BY effective_at ASC',
            [product.id]
        );
        assert.equal(histAfterCreate.length, 1);
        assert.equal(histAfterCreate[0].changed_by, owner.id);
        assert.equal(histAfterCreate[0].retail_price, '25000.00');
        assert.equal(histAfterCreate[0].hpp, '12000.00');

        // Update non-harga + nilai harga/hpp numerik identik (25000 vs '25000.00') -> TIDAK menambah histori
        const nonPriceRes = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Croissant Butter`,
                retail_price: 25000,
                hpp: '12000.00',
                version: 1,
            }),
        });
        assert.equal(nonPriceRes.status, 200);
        assert.equal((await nonPriceRes.json()).data.product.version, 2);

        const { rows: histAfterNoChange } = await pool.query(
            'SELECT id FROM public.product_price_histories WHERE product_id = $1',
            [product.id]
        );
        assert.equal(histAfterNoChange.length, 1);

        // Ubah retail_price -> +1 histori
        const priceChangeRes = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ retail_price: 28000, version: 2 }),
        });
        assert.equal(priceChangeRes.status, 200);

        // Ubah hpp -> +1 histori
        const hppChangeRes = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ hpp: 13500, version: 3 }),
        });
        assert.equal(hppChangeRes.status, 200);

        const { rows: histAll } = await pool.query(
            'SELECT retail_price, hpp FROM public.product_price_histories WHERE product_id = $1 ORDER BY effective_at ASC',
            [product.id]
        );
        assert.equal(histAll.length, 3);
        assert.deepEqual(
            histAll.map((r) => [r.retail_price, r.hpp]),
            [
                ['25000.00', '12000.00'],
                ['28000.00', '12000.00'],
                ['28000.00', '13500.00'],
            ]
        );

        // Direct SQL INSERT/UPDATE harga tanpa app.current_actor_id -> PostgreSQL reject dan rollback
        const missingActorId = randomUUID();
        await assert.rejects(
            () =>
                pool.query(
                    `INSERT INTO public.products (id, product_category_id, name, retail_price, hpp)
                     VALUES ($1, $2, 'Illegal', 1000, 500)`,
                    [missingActorId, catId]
                ),
            (err) => err && err.code === '22023'
        );
        const { rows: checkPhantom } = await pool.query(
            'SELECT id FROM public.products WHERE id = $1',
            [missingActorId]
        );
        assert.equal(checkPhantom.length, 0);

        await assert.rejects(
            () =>
                pool.query(
                    'UPDATE public.products SET retail_price = 99999 WHERE id = $1',
                    [product.id]
                ),
            (err) => err && err.code === '22023'
        );
        const { rows: [afterDirectFail] } = await pool.query(
            'SELECT retail_price FROM public.products WHERE id = $1',
            [product.id]
        );
        assert.equal(afterDirectFail.retail_price, '28000.00');

        // Direct SQL UPDATE non-price (description) tanpa actor context -> diizinkan trigger WHEN
        await pool.query("UPDATE public.products SET description = 'Direct CMS' WHERE id = $1", [product.id]);

        // Dua perubahan harga beruntun dalam 1 transaksi SQL -> effective_at naik +1 microsecond tanpa konflik UNIQUE
        const sameTxClient = await pool.connect();
        try {
            await sameTxClient.query('BEGIN');
            await sameTxClient.query("SELECT set_config('app.current_actor_id', $1, true)", [owner.id]);
            await sameTxClient.query('UPDATE public.products SET retail_price = 29000.00 WHERE id = $1', [product.id]);
            await sameTxClient.query('UPDATE public.products SET retail_price = 30000.00 WHERE id = $1', [product.id]);
            await sameTxClient.query('COMMIT');
        } finally {
            sameTxClient.release();
        }
        const { rows: afterSameTxHist } = await pool.query(
            'SELECT retail_price, effective_at FROM public.product_price_histories WHERE product_id = $1 ORDER BY effective_at ASC',
            [product.id]
        );
        assert.equal(afterSameTxHist.length, 5);
        assert.equal(afterSameTxHist[3].retail_price, '29000.00');
        assert.equal(afterSameTxHist[4].retail_price, '30000.00');

        // Atomicity: audit failure setelah INSERT products & trigger me-rollback keduanya (0 baris tersisa)
        const rollbackProductName = `${TEST_PREFIX} Rollback Atomik`;
        const { rows: [histCountBeforeRollback] } = await pool.query(
            `SELECT count(*)::int AS total
             FROM public.product_price_histories pph
             INNER JOIN public.products p ON p.id = pph.product_id
             WHERE p.product_category_id = $1`,
            [catId]
        );
        const failingService = createProductService({
            db: {
                query: (text, params) => pool.query(text, params),
                pool,
            },
            auditService: {
                recordAuditLog: async () => {
                    throw new Error('Simulasi gagal audit log');
                },
            },
        });
        await assert.rejects(
            () =>
                failingService.createProduct({
                    actorId: owner.id,
                    actorSessionId: ownerSession.sessionId,
                    data: {
                        product_category_id: catId,
                        name: rollbackProductName,
                        retail_price: 50000,
                        hpp: 25000,
                    },
                }),
            /Simulasi gagal audit log/
        );

        const { rows: rolledBackProds } = await pool.query(
            'SELECT id FROM public.products WHERE name = $1',
            [rollbackProductName]
        );
        assert.equal(rolledBackProds.length, 0);

        const { rows: [histCountAfterRollback] } = await pool.query(
            `SELECT count(*)::int AS total
             FROM public.product_price_histories pph
             INNER JOIN public.products p ON p.id = pph.product_id
             WHERE p.product_category_id = $1`,
            [catId]
        );
        assert.equal(histCountAfterRollback.total, histCountBeforeRollback.total);

        // Kategori nonaktif: tolak pindah ke kategori nonaktif (400), tetapi izinkan edit produk yang kategori lamanya nonaktif
        const inactiveCatRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Nonaktif`, is_active: false }),
        });
        assert.equal(inactiveCatRes.status, 201);
        const inactiveCatId = (await inactiveCatRes.json()).data.category.id;
        createdCategoryIds.add(inactiveCatId);

        const moveToInactiveRes = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ product_category_id: inactiveCatId, version: 4 }),
        });
        assert.equal(moveToInactiveRes.status, 400);

        // Nonaktifkan kategori utama lalu edit produk dengan kategori tetap (harus 200)
        const catDetailBeforeDisable = await fetch(`${baseUrl}/api/v1/product-categories/${catId}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        const catVersion = (await catDetailBeforeDisable.json()).data.category.version;
        const disableCatRes = await fetch(`${baseUrl}/api/v1/product-categories/${catId}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ is_active: false, version: catVersion }),
        });
        assert.equal(disableCatRes.status, 200);

        const editSameInactiveCatRes = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ product_category_id: catId, name: `${TEST_PREFIX} Croissant Tetap`, version: 4 }),
        });
        assert.equal(editSameInactiveCatRes.status, 200);
    });

    it('D2 RBAC: ADMIN hanya akses/edit CMS tanpa pernah menerima hpp, ditolak 403 di field master & price-histories', async () => {
        const owner = await createTestUser({ suffix: 'd2_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'd2_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'd2_spg', role: 'SPG' });
        const pendingOwner = await createTestUser({
            suffix: 'd2_must_change',
            role: 'SUPERADMIN',
            mustChangePassword: true,
        });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);
        const pendingSession = await insertActiveSession(pendingOwner.id);

        const catRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} D2 Cat` }),
        });
        const catId = (await catRes.json()).data.category.id;
        createdCategoryIds.add(catId);

        const prodRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: catId,
                name: `${TEST_PREFIX} Brioche`,
                retail_price: 30000,
                hpp: 14500,
                can_sell_individually: true,
            }),
        });
        const product = (await prodRes.json()).data.product;
        createdProductIds.add(product.id);

        // must_change_password=true -> 403
        const pendingRes = await fetch(`${baseUrl}/api/v1/products`, {
            headers: { Cookie: pendingSession.cookieHeader },
        });
        assert.equal(pendingRes.status, 403);

        // SPG ditolak 403 di semua endpoint produk
        const spgListRes = await fetch(`${baseUrl}/api/v1/products`, {
            headers: { Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgListRes.status, 403);

        // ADMIN GET list & detail: tidak ada key hpp sama sekali
        const adminListRes = await fetch(`${baseUrl}/api/v1/products?search=${encodeURIComponent(TEST_PREFIX)}`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminListRes.status, 200);
        const adminListBody = await adminListRes.json();
        const adminItem = adminListBody.data.products.find((p) => p.id === product.id);
        assert.ok(adminItem);
        assert.equal('hpp' in adminItem, false);

        const adminDetailRes = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminDetailRes.status, 200);
        const adminDetail = (await adminDetailRes.json()).data.product;
        assert.equal('hpp' in adminDetail, false);

        // ADMIN tidak boleh sort_by=hpp (400 validation) atau akses price-histories (403) atau POST product (403)
        const adminSortHpp = await fetch(`${baseUrl}/api/v1/products?sort_by=hpp`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminSortHpp.status, 400);

        const adminHistRes = await fetch(`${baseUrl}/api/v1/products/${product.id}/price-histories`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminHistRes.status, 403);

        const adminCreateRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: catId,
                name: 'Blocked',
                retail_price: 1000,
                hpp: 500,
            }),
        });
        assert.equal(adminCreateRes.status, 403);

        // ADMIN mencoba ubah setiap field master (termasuk nilai tidak valid / tanpa version) -> harus 403 sebelum validasi schema
        for (const payload of [
            { retail_price: 99999, version: 1 },
            { retail_price: 'bukan-angka', version: 1 },
            { hpp: -1 },
            { hpp: 1000, version: 1 },
            { is_active: false, version: 1 },
            { can_sell_individually: false, version: 1 },
            { name: 'Nama Palsu', version: 1 },
            { product_category_id: catId, version: 1 },
        ]) {
            const forbiddenPatch = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: adminSession.cookieHeader,
                },
                body: JSON.stringify(payload),
            });
            assert.equal(forbiddenPatch.status, 403);
        }

        const { rows: [histBeforeAdminCms] } = await pool.query(
            'SELECT count(*)::int AS total FROM public.product_price_histories WHERE product_id = $1',
            [product.id]
        );

        // ADMIN sukses ubah CMS fields -> 200, tanpa hpp, histori harga tidak bertambah, audit PRODUCT_CMS_UPDATED tercatat tanpa hpp
        const adminCmsPatch = await fetch(`${baseUrl}/api/v1/products/${product.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({
                description: 'Brioche lembut mentega Prancis',
                composition: 'Tepung terigu, mentega, telur',
                is_published: true,
                version: 1,
            }),
        });
        assert.equal(adminCmsPatch.status, 200);
        const cmsProduct = (await adminCmsPatch.json()).data.product;
        assert.equal('hpp' in cmsProduct, false);
        assert.equal(cmsProduct.is_published, true);
        assert.equal(cmsProduct.version, 2);

        const { rows: [histAfterAdminCms] } = await pool.query(
            'SELECT count(*)::int AS total FROM public.product_price_histories WHERE product_id = $1',
            [product.id]
        );
        assert.equal(histAfterAdminCms.total, histBeforeAdminCms.total);

        const { rows: auditCmsRows } = await pool.query(
            `SELECT action, before_data, after_data
             FROM public.audit_logs
             WHERE entity_type = 'PRODUCT' AND entity_id = $1 AND action = 'PRODUCT_CMS_UPDATED'`,
            [product.id]
        );
        assert.equal(auditCmsRows.length, 1);
        assert.equal('hpp' in auditCmsRows[0].after_data, false);
        assert.equal('hpp' in auditCmsRows[0].before_data, false);
    });

    it('Race concurrency PostgreSQL: 2 PATCH paralel dengan version sama pada produk hanya meloloskan 1 (200) dan 1 konflik (409)', async () => {
        const owner = await createTestUser({ suffix: 'race_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const { rows: [cat] } = await pool.query(
            `INSERT INTO public.product_categories (name)
             VALUES ($1)
             RETURNING id`,
            [`${TEST_PREFIX} Race Cat`]
        );
        createdCategoryIds.add(cat.id);

        const prodId = randomUUID();
        const clientSetup = await pool.connect();
        try {
            await clientSetup.query('BEGIN');
            await clientSetup.query("SELECT set_config('app.current_actor_id', $1, true)", [owner.id]);
            await clientSetup.query(
                `INSERT INTO public.products (id, product_category_id, name, retail_price, hpp)
                 VALUES ($1, $2, $3, 10000.00, 5000.00)`,
                [prodId, cat.id, `${TEST_PREFIX} Race Produk`]
            );
            await clientSetup.query('COMMIT');
        } finally {
            clientSetup.release();
        }
        createdProductIds.add(prodId);

        const raceAppName = `ak_bakery_catalog_race_${Date.now()}`;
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
                                sql.includes('FROM public.products') &&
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
            unconfirmedRaceUsers.set(owner.id, new Error('Race catalog belum selesai'));

            const req1 = fetch(`${raceBaseUrl}/api/v1/products/${prodId}`, {
                method: 'PATCH',
                signal: raceSignal(abortController, 5000),
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ retail_price: 12000, version: 1 }),
            });
            requests.push(req1);

            await waitWithTimeout(firstLocked.promise, 4000, 'req1 memegang lock FOR UPDATE');

            const req2 = fetch(`${raceBaseUrl}/api/v1/products/${prodId}`, {
                method: 'PATCH',
                signal: raceSignal(abortController, 5000),
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ retail_price: 14000, version: 1 }),
            });
            requests.push(req2);

            // Buktikan di PostgreSQL bahwa req2 benar-benar sedang diblokir oleh req1 di FOR UPDATE
            await waitForBlockedBackend(raceAppName, 4000);
            releaseFirst.resolve();

            const [res1, res2] = await Promise.all([req1, req2]);
            const statuses = [res1.status, res2.status].sort();
            assert.deepEqual(statuses, [200, 409]);

            const { rows: histRows } = await pool.query(
                'SELECT retail_price FROM public.product_price_histories WHERE product_id = $1',
                [prodId]
            );
            assert.equal(histRows.length, 2);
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

    it('Engine lookup histori harga (EXACT, DATE_ONLY batas midnight WIB, INITIAL_FALLBACK, batch) dan endpoint GET price-histories', async () => {
        const owner = await createTestUser({ suffix: 'hist_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const catRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Hist Cat` }),
        });
        const catId = (await catRes.json()).data.category.id;
        createdCategoryIds.add(catId);

        const prodARes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: catId,
                name: `${TEST_PREFIX} Lapis Legit`,
                retail_price: 100000,
                hpp: 55000,
            }),
        });
        const prodA = (await prodARes.json()).data.product;
        createdProductIds.add(prodA.id);

        const prodBRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: catId,
                name: `${TEST_PREFIX} Kastengel`,
                retail_price: 80000,
                hpp: 40000,
            }),
        });
        const prodB = (await prodBRes.json()).data.product;
        createdProductIds.add(prodB.id);

        // Siapkan timestamp terkontrol lintas midnight WIB pada prodA dan masa depan pada prodB
        await pool.query('DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])', [
            [prodA.id, prodB.id],
        ]);

        const histA1 = randomUUID();
        const histA2 = randomUUID();
        const histA3 = randomUUID();
        const histB1 = randomUUID();
        const histB2 = randomUUID();

        await pool.query(
            `INSERT INTO public.product_price_histories (id, product_id, retail_price, hpp, effective_at, changed_by)
             VALUES
                ($1, $2, 100000.00, 55000.00, '2026-05-10T08:00:00+07:00', $3),
                ($4, $2, 110000.00, 60000.00, '2026-05-10T23:59:59+07:00', $3),
                ($5, $2, 120000.00, 65000.00, '2026-05-11T00:00:00+07:00', $3),
                ($6, $7, 85000.00,  42000.00, '2026-05-15T09:00:00+07:00', $3),
                ($8, $7, 90000.00,  45000.00, '2026-05-15T09:00:00.123456+07:00', $3)`,
            [histA1, prodA.id, owner.id, histA2, histA3, histB1, prodB.id, histB2]
        );

        const priceService = createPriceHistoryService({ db: pool });

        // EXACT dengan presisi mikrodetik tidak terpotong ke milidetik
        const exactMicrosecondMatch = await priceService.resolveProductPriceAt(pool, {
            productId: prodB.id,
            timingBasis: 'EXACT',
            occurredAt: '2026-05-15T09:00:00.123456+07:00',
        });
        assert.equal(exactMicrosecondMatch.price_history_id, histB2);
        assert.equal(exactMicrosecondMatch.retail_price, '90000.00');
        assert.equal(exactMicrosecondMatch.hpp_basis, HPP_BASIS.HISTORY_EXACT);

        // EXACT
        const exactEndOfDay = await priceService.resolveProductPriceAt(pool, {
            productId: prodA.id,
            timingBasis: 'EXACT',
            occurredAt: '2026-05-10T23:59:59+07:00',
        });
        assert.equal(exactEndOfDay.price_history_id, histA2);
        assert.equal(exactEndOfDay.hpp_basis, HPP_BASIS.HISTORY_EXACT);

        const exactBeforeInitial = await priceService.resolveProductPriceAt(pool, {
            productId: prodA.id,
            timingBasis: 'EXACT',
            occurredAt: '2026-05-10T07:59:59+07:00',
        });
        assert.equal(exactBeforeInitial.price_history_id, histA1);
        assert.equal(exactBeforeInitial.hpp_basis, HPP_BASIS.INITIAL_FALLBACK);

        // DATE_ONLY batas midnight WIB
        const dateMay10 = await priceService.resolveProductPriceAt(pool, {
            productId: prodA.id,
            timingBasis: 'DATE_ONLY',
            businessDate: '2026-05-10',
        });
        assert.equal(dateMay10.price_history_id, histA2);
        assert.equal(dateMay10.retail_price, '110000.00');
        assert.equal(dateMay10.hpp_basis, HPP_BASIS.HISTORY_DATE);

        const dateMay11 = await priceService.resolveProductPriceAt(pool, {
            productId: prodA.id,
            timingBasis: 'DATE_ONLY',
            businessDate: '2026-05-11',
        });
        assert.equal(dateMay11.price_history_id, histA3);
        assert.equal(dateMay11.hpp_basis, HPP_BASIS.HISTORY_DATE);

        const dateBeforeInitial = await priceService.resolveProductPriceAt(pool, {
            productId: prodA.id,
            timingBasis: 'DATE_ONLY',
            businessDate: '2026-05-09',
        });
        assert.equal(dateBeforeInitial.price_history_id, histA1);
        assert.equal(dateBeforeInitial.hpp_basis, HPP_BASIS.INITIAL_FALLBACK);

        // Batch resolution
        const batch = await priceService.resolveProductsPriceBatch(pool, {
            productIds: [prodA.id, prodB.id, prodA.id],
            timingBasis: 'DATE_ONLY',
            businessDate: '2026-05-10',
        });
        assert.equal(batch.size, 2);
        assert.equal(batch.get(prodA.id).price_history_id, histA2);
        assert.equal(batch.get(prodA.id).hpp_basis, HPP_BASIS.HISTORY_DATE);
        assert.equal(batch.get(prodB.id).price_history_id, histB1);
        assert.equal(batch.get(prodB.id).hpp_basis, HPP_BASIS.INITIAL_FALLBACK);

        // HTTP GET /api/v1/products/:id/price-histories dengan filter tanggal WIB & sort_order
        const histRes = await fetch(
            `${baseUrl}/api/v1/products/${prodA.id}/price-histories?from_date=2026-05-10&to_date=2026-05-10&sort_order=asc`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(histRes.status, 200);
        const histBody = await histRes.json();
        assert.equal(histBody.data.price_histories.length, 2);
        assert.deepEqual(
            histBody.data.price_histories.map((h) => h.id),
            [histA1, histA2]
        );
        assert.equal(histBody.data.price_histories[0].changed_by_username, owner.username);

        // Produk tidak ada -> 404
        const notFoundRes = await fetch(
            `${baseUrl}/api/v1/products/${randomUUID()}/price-histories`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(notFoundRes.status, 404);
    });

    it('product_code: normalisasi UPPERCASE, search, duplikat CI 409, RBAC ADMIN 403, dan audit update/clear', async () => {
        const owner = await createTestUser({ suffix: 'pc_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'pc_admin', role: 'ADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);

        const catRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} PC Cat` }),
        });
        assert.equal(catRes.status, 201);
        const catId = (await catRes.json()).data.category.id;
        createdCategoryIds.add(catId);

        const codeInitial = `P_${Date.now().toString().slice(-6)}`;
        const codeUpdated = `P_UPD_${Date.now().toString().slice(-5)}`;

        // 1. SUPERADMIN create dengan spasi & lowercase -> tersimpan UPPERCASE
        const createRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: catId,
                product_code: ` ${codeInitial.toLowerCase()} `,
                name: `${TEST_PREFIX} Sourdough Code`,
                retail_price: 16800,
                hpp: 5900,
            }),
        });
        assert.equal(createRes.status, 201);
        const createdProd = (await createRes.json()).data.product;
        createdProductIds.add(createdProd.id);
        assert.equal(createdProd.product_code, codeInitial);

        // 2. Duplikat case-insensitive -> 409 Conflict
        const dupRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                product_category_id: catId,
                product_code: codeInitial.toLowerCase(),
                name: `${TEST_PREFIX} Sourdough Duplikat`,
                retail_price: 16800,
                hpp: 5900,
            }),
        });
        assert.equal(dupRes.status, 409);

        // 3. Search berdasarkan product_code (ADMIN melihat product_code tanpa hpp)
        const adminSearchRes = await fetch(
            `${baseUrl}/api/v1/products?search=${encodeURIComponent(codeInitial)}`,
            { headers: { Cookie: adminSession.cookieHeader } }
        );
        assert.equal(adminSearchRes.status, 200);
        const adminSearchJson = await adminSearchRes.json();
        assert.equal(adminSearchJson.data.products.length, 1);
        assert.equal(adminSearchJson.data.products[0].id, createdProd.id);
        assert.equal(adminSearchJson.data.products[0].product_code, codeInitial);
        assert.equal('hpp' in adminSearchJson.data.products[0], false);

        // 4. ADMIN dilarang mengubah product_code (403 pre-validation, termasuk payload invalid tanpa version)
        const adminPatchRes = await fetch(`${baseUrl}/api/v1/products/${createdProd.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({ product_code: codeUpdated, version: 1 }),
        });
        assert.equal(adminPatchRes.status, 403);

        const adminInvalidPreValRes = await fetch(`${baseUrl}/api/v1/products/${createdProd.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({ product_code: 'invalid!' }),
        });
        assert.equal(adminInvalidPreValRes.status, 403);

        // 5. SUPERADMIN ubah product_code -> clear ke null -> tercatat di audit_logs
        const updRes = await fetch(`${baseUrl}/api/v1/products/${createdProd.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ product_code: codeUpdated.toLowerCase(), version: 1 }),
        });
        assert.equal(updRes.status, 200);
        const updProd = (await updRes.json()).data.product;
        assert.equal(updProd.product_code, codeUpdated);
        assert.equal(updProd.version, 2);

        const clearRes = await fetch(`${baseUrl}/api/v1/products/${createdProd.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ product_code: null, version: 2 }),
        });
        assert.equal(clearRes.status, 200);
        assert.equal((await clearRes.json()).data.product.product_code, null);

        const { rows: pcAuditRows } = await pool.query(
            `SELECT action, before_data, after_data
             FROM public.audit_logs
             WHERE entity_type = 'PRODUCT' AND entity_id = $1
             ORDER BY created_at ASC, id ASC`,
            [createdProd.id]
        );
        assert.equal(pcAuditRows.length, 3);
        assert.equal(pcAuditRows[0].action, 'PRODUCT_CREATED');
        assert.equal(pcAuditRows[0].after_data.product_code, codeInitial);
        assert.equal(pcAuditRows[1].action, 'PRODUCT_UPDATED');
        assert.equal(pcAuditRows[1].before_data.product_code, codeInitial);
        assert.equal(pcAuditRows[1].after_data.product_code, codeUpdated);
        assert.equal(pcAuditRows[2].action, 'PRODUCT_UPDATED');
        assert.equal(pcAuditRows[2].before_data.product_code, codeUpdated);
        assert.equal(pcAuditRows[2].after_data.product_code, null);

        // 6. Race 2 POST paralel dengan product_code sama beda case -> tepat 1x 201 & 1x 409
        const raceCode = `P_RACE_${Date.now().toString().slice(-6)}`;
        const [raceResA, raceResB] = await Promise.all([
            fetch(`${baseUrl}/api/v1/products`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    product_category_id: catId,
                    product_code: raceCode.toLowerCase(),
                    name: `${TEST_PREFIX} Race Code A`,
                    retail_price: 15000,
                    hpp: 6000,
                }),
            }),
            fetch(`${baseUrl}/api/v1/products`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    product_category_id: catId,
                    product_code: raceCode.toUpperCase(),
                    name: `${TEST_PREFIX} Race Code B`,
                    retail_price: 15000,
                    hpp: 6000,
                }),
            }),
        ]);
        const raceBodyA = await raceResA.json();
        const raceBodyB = await raceResB.json();
        if (raceResA.status === 201 && raceBodyA?.data?.product?.id) {
            createdProductIds.add(raceBodyA.data.product.id);
        }
        if (raceResB.status === 201 && raceBodyB?.data?.product?.id) {
            createdProductIds.add(raceBodyB.data.product.id);
        }
        assert.deepEqual([raceResA.status, raceResB.status].sort((a, b) => a - b), [201, 409]);
    });
});
