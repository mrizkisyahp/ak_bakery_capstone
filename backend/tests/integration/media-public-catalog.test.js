const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const { startTestServer, pool } = require('../helpers/testServer');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { MAX_IMAGE_BYTES } = require('../../src/utils/image.util');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_media_pub_${Date.now()}`;
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const WEBP_BYTES = Buffer.from('RIFF\x12\x00\x00\x00WEBP', 'latin1');

describe('Integration: Slice 8 (Media Gallery, Partial Unique Index, & Public Catalog API D3)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;
    const createdUserIds = new Set();
    const createdCategoryIds = new Set();
    const createdProductIds = new Set();
    const createdSnackboxIds = new Set();

    async function createTestUser({ suffix, role = 'SUPERADMIN' }) {
        const id = randomUUID();
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${username}@example.test`;

        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address,
                role, is_active, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false)`,
            [id, `User ${suffix}`, username, email, dummyHash, '08123456789', 'Jl. Kenanga No. 8', role]
        );
        createdUserIds.add(id);
        return { id, username, role };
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

    async function cleanupFixtures() {
        const userIds = [...createdUserIds];
        const categoryIds = [...createdCategoryIds];
        const productIds = [...createdProductIds];
        const snackboxIds = [...createdSnackboxIds];

        if (snackboxIds.length > 0) {
            await pool.query('DELETE FROM public.snackbox_images WHERE snackbox_id = ANY($1::uuid[])', [snackboxIds]);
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
                `DELETE FROM public.product_images
                 WHERE product_id = ANY($1::uuid[])
                    OR product_id IN (SELECT id FROM public.products WHERE product_category_id = ANY($2::uuid[]))`,
                [productIds, categoryIds]
            );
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

        createdUserIds.clear();
        createdCategoryIds.clear();
        createdProductIds.clear();
        createdSnackboxIds.clear();
    }

    before(async () => {
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
        dummyHash = await hashPassword('MediaTest123!');
    });

    afterEach(async () => {
        await cleanupFixtures();
    });

    after(async () => {
        await closeServerFn?.();
    });

    it('Galeri produk & snackbox: multipart memory upload, magic bytes, partial unique primary, promosi otomatis saat hapus, RBAC D2 ADMIN, dan atomisitas cleanup', async () => {
        const owner = await createTestUser({ suffix: 'gal_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'gal_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'gal_spg', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        const catRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({ name: `${TEST_PREFIX} Roti` }),
        });
        const catId = (await catRes.json()).data.category.id;
        createdCategoryIds.add(catId);

        const prodRes = await fetch(`${baseUrl}/api/v1/products`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({
                product_category_id: catId,
                name: `${TEST_PREFIX} Baguette`,
                retail_price: 22000,
                hpp: 9000,
                is_published: true,
            }),
        });
        const prodId = (await prodRes.json()).data.product.id;
        createdProductIds.add(prodId);

        const sbRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Box`,
                packaging_cost: 2000,
                is_published: true,
                items: [{ product_id: prodId, quantity: 1 }],
            }),
        });
        const sbId = (await sbRes.json()).data.snackbox.id;
        createdSnackboxIds.add(sbId);

        // SPG ditolak 403 & CSRF origin salah ditolak 403
        const spgForm = new FormData();
        spgForm.append('image', new Blob([PNG_BYTES], { type: 'image/png' }), 'a.png');
        const spgRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: spgSession.cookieHeader },
            body: spgForm,
        });
        assert.equal(spgRes.status, 403);

        const badOriginRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images`, {
            method: 'POST',
            headers: { Origin: 'https://evil.example', Cookie: adminSession.cookieHeader },
            body: spgForm,
        });
        assert.equal(badOriginRes.status, 403);

        // MIME spoofing (PNG bytes ber-MIME image/jpeg) -> 400
        const spoofForm = new FormData();
        spoofForm.append('image', new Blob([PNG_BYTES], { type: 'image/jpeg' }), 'spoof.jpg');
        const spoofRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: spoofForm,
        });
        assert.equal(spoofRes.status, 400);

        // Oversized > 5 MB -> 413
        const bigForm = new FormData();
        bigForm.append('image', new Blob([Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_IMAGE_BYTES + 10)])], { type: 'image/png' }), 'big.png');
        const bigRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: bigForm,
        });
        assert.equal(bigRes.status, 413);

        // ADMIN unggah gambar 1 (PNG) -> otomatis is_primary=true, position=0
        const form1 = new FormData();
        form1.append('image', new Blob([PNG_BYTES], { type: 'image/png' }), '1.png');
        const up1Res = await fetch(`${baseUrl}/api/v1/products/${prodId}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: form1,
        });
        assert.equal(up1Res.status, 201);
        const img1 = (await up1Res.json()).data.image;
        assert.equal(img1.is_primary, true);
        assert.equal(img1.position, 0);
        assert.equal('public_id' in img1, false);

        // ADMIN unggah gambar 2 (JPEG) -> position=1, is_primary=false
        const form2 = new FormData();
        form2.append('image', new Blob([JPEG_BYTES], { type: 'image/jpeg' }), '2.jpg');
        const up2Res = await fetch(`${baseUrl}/api/v1/products/${prodId}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: form2,
        });
        assert.equal(up2Res.status, 201);
        const img2 = (await up2Res.json()).data.image;
        assert.equal(img2.is_primary, false);
        assert.equal(img2.position, 1);

        // Duplikat position -> 409
        const dupPosForm = new FormData();
        dupPosForm.append('image', new Blob([WEBP_BYTES], { type: 'image/webp' }), 'dup.webp');
        dupPosForm.append('position', '1');
        const dupPosRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: dupPosForm,
        });
        assert.equal(dupPosRes.status, 409);

        // Switch primary ke img2 lewat PATCH -> berhasil & hanya img2 yang primary
        const switchRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images/${img2.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: JSON.stringify({ is_primary: true }),
        });
        assert.equal(switchRes.status, 200);
        assert.equal((await switchRes.json()).data.image.is_primary, true);

        // PostgreSQL partial UNIQUE index menolak paksa baris is_primary=true kedua
        await assert.rejects(
            () =>
                pool.query(
                    `INSERT INTO public.product_images (product_id, url, position, is_primary)
                     VALUES ($1, 'https://illegal.example/x.png', 99, true)`,
                    [prodId]
                ),
            (err) => err && err.code === '23505'
        );

        // Menurunkan primary langsung -> 400
        const unsetPrimaryRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images/${img2.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: JSON.stringify({ is_primary: false }),
        });
        assert.equal(unsetPrimaryRes.status, 400);

        // Hapus primary (img2) -> img1 (position=0) otomatis dipromosikan menjadi primary
        const delPrimaryRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/images/${img2.id}`, {
            method: 'DELETE',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
        });
        assert.equal(delPrimaryRes.status, 200);
        assert.equal((await delPrimaryRes.json()).data.promoted_primary_image_id, img1.id);

        // Snackbox image upload (WebP) oleh ADMIN & verifikasi partial index snackbox_images
        const sbForm = new FormData();
        sbForm.append('image', new Blob([WEBP_BYTES], { type: 'image/webp' }), 'box.webp');
        const sbUpRes = await fetch(`${baseUrl}/api/v1/snackboxes/${sbId}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: sbForm,
        });
        assert.equal(sbUpRes.status, 201);
        const sbImg = (await sbUpRes.json()).data.image;
        assert.equal(sbImg.is_primary, true);

        // GET /products, GET /products/:id, GET /snackboxes, GET /snackboxes/:id menyertakan primary_image_url (OWNER & ADMIN)
        for (const sess of [ownerSession, adminSession]) {
            const pList = await fetch(`${baseUrl}/api/v1/products?limit=100`, {
                headers: { Origin: ORIGIN, Cookie: sess.cookieHeader },
            });
            assert.equal(pList.status, 200);
            const foundProd = (await pList.json()).data.products.find((p) => p.id === prodId);
            assert.equal(foundProd.primary_image_url, img1.url);
            if (sess === adminSession) assert.equal('hpp' in foundProd, false);

            const pDet = await fetch(`${baseUrl}/api/v1/products/${prodId}`, {
                headers: { Origin: ORIGIN, Cookie: sess.cookieHeader },
            });
            assert.equal(pDet.status, 200);
            const pDetObj = (await pDet.json()).data.product;
            assert.equal(pDetObj.primary_image_url, img1.url);
            if (sess === adminSession) assert.equal('hpp' in pDetObj, false);

            const sList = await fetch(`${baseUrl}/api/v1/snackboxes?limit=100`, {
                headers: { Origin: ORIGIN, Cookie: sess.cookieHeader },
            });
            assert.equal(sList.status, 200);
            const foundSb = (await sList.json()).data.snackboxes.find((s) => s.id === sbId);
            assert.equal(foundSb.primary_image_url, sbImg.url);
            if (sess === adminSession) {
                assert.equal('packaging_cost' in foundSb, false);
                assert.equal('estimated_hpp' in foundSb, false);
            }

            const sDet = await fetch(`${baseUrl}/api/v1/snackboxes/${sbId}`, {
                headers: { Origin: ORIGIN, Cookie: sess.cookieHeader },
            });
            assert.equal(sDet.status, 200);
            const sDetObj = (await sDet.json()).data.snackbox;
            assert.equal(sDetObj.primary_image_url, sbImg.url);
            if (sess === adminSession) {
                assert.equal('packaging_cost' in sDetObj, false);
                assert.equal('estimated_hpp' in sDetObj, false);
            }
        }

        await assert.rejects(
            () =>
                pool.query(
                    `INSERT INTO public.snackbox_images (snackbox_id, url, position, is_primary)
                     VALUES ($1, 'https://illegal.example/sb.webp', 99, true)`,
                    [sbId]
                ),
            (err) => err && err.code === '23505'
        );
    });

    it('Public Catalog API (D3): filter ketat aktif+terpublikasi+jual satuan, dukung snackbox berkomponen non-individual aktif, zero hpp/packaging_cost/public_id', async () => {
        const owner = await createTestUser({ suffix: 'pub_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'pub_admin', role: 'ADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);

        const activeCatRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({ name: `${TEST_PREFIX} Roti Publik` }),
        });
        const activeCatId = (await activeCatRes.json()).data.category.id;
        createdCategoryIds.add(activeCatId);

        async function postProduct(payload) {
            const res = await fetch(`${baseUrl}/api/v1/products`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
                body: JSON.stringify({ product_category_id: activeCatId, ...payload }),
            });
            assert.equal(res.status, 201);
            const p = (await res.json()).data.product;
            createdProductIds.add(p.id);
            return p;
        }

        const visibleProd = await postProduct({
            name: `${TEST_PREFIX} Roti Keju`,
            retail_price: 15000,
            hpp: 7000,
            is_active: true,
            can_sell_individually: true,
            is_published: true,
            description: 'Roti keju panggang',
        });
        const draftProd = await postProduct({
            name: `${TEST_PREFIX} Roti Draft`,
            retail_price: 15000,
            hpp: 7000,
            is_active: true,
            can_sell_individually: true,
            is_published: false,
        });
        const inactiveProd = await postProduct({
            name: `${TEST_PREFIX} Roti Nonaktif`,
            retail_price: 15000,
            hpp: 7000,
            is_active: false,
            can_sell_individually: true,
            is_published: true,
        });
        const componentOnlyProd = await postProduct({
            name: `${TEST_PREFIX} Air Mineral Komponen`,
            retail_price: 5000,
            hpp: 2500,
            is_active: true,
            can_sell_individually: false,
            is_published: true,
        });

        // Upload gambar ke visibleProd
        const imgForm = new FormData();
        imgForm.append('image', new Blob([PNG_BYTES], { type: 'image/png' }), 'keju.png');
        const imgRes = await fetch(`${baseUrl}/api/v1/products/${visibleProd.id}/images`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: imgForm,
        });
        assert.equal(imgRes.status, 201);

        // Snackbox publik dengan komponen componentOnlyProd (can_sell_individually=false tapi aktif) -> HARUS muncul
        const sbPubRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Paket Publik`,
                packaging_cost: 2000,
                is_active: true,
                is_published: true,
                items: [
                    { product_id: visibleProd.id, quantity: 1 },
                    { product_id: componentOnlyProd.id, quantity: 1 },
                ],
            }),
        });
        const sbPub = (await sbPubRes.json()).data.snackbox;
        createdSnackboxIds.add(sbPub.id);

        // Snackbox yang mengandung komponen nonaktif -> HARUS tersembunyi di publik
        const sbDisabledCompRes = await fetch(`${baseUrl}/api/v1/snackboxes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Paket Akan Nonaktif`,
                packaging_cost: 2000,
                is_active: true,
                is_published: true,
                items: [{ product_id: componentOnlyProd.id, quantity: 2 }],
            }),
        });
        const sbBroken = (await sbDisabledCompRes.json()).data.snackbox;
        createdSnackboxIds.add(sbBroken.id);

        // Public Categories (tanpa cookie)
        const catPubRes = await fetch(`${baseUrl}/api/v1/public/catalog/categories`);
        assert.equal(catPubRes.status, 200);
        const catEntry = (await catPubRes.json()).data.categories.find((c) => c.id === activeCatId);
        assert.equal(catEntry.published_product_count, 1);

        // Public Products list & detail
        const prodPubListRes = await fetch(
            `${baseUrl}/api/v1/public/catalog/products?category_id=${activeCatId}`
        );
        assert.equal(prodPubListRes.status, 200);
        const prodPubItems = (await prodPubListRes.json()).data.products;
        assert.equal(prodPubItems.length, 1);
        assert.equal(prodPubItems[0].id, visibleProd.id);
        assert.ok(prodPubItems[0].primary_image_url);
        assert.equal('hpp' in prodPubItems[0], false);
        assert.equal('public_id' in prodPubItems[0].images[0], false);

        for (const hiddenId of [draftProd.id, inactiveProd.id, componentOnlyProd.id]) {
            const hiddenRes = await fetch(`${baseUrl}/api/v1/public/catalog/products/${hiddenId}`);
            assert.equal(hiddenRes.status, 404);
        }

        // Public Snackboxes sebelum menonaktifkan componentOnlyProd
        const sbDetailOk = await fetch(`${baseUrl}/api/v1/public/catalog/snackboxes/${sbPub.id}`);
        assert.equal(sbDetailOk.status, 200);
        const sbDetailBody = (await sbDetailOk.json()).data.snackbox;
        assert.equal(sbDetailBody.suggested_retail_price, '20000.00');
        assert.equal(sbDetailBody.primary_image_url, null);
        assert.equal('packaging_cost' in sbDetailBody, false);
        assert.equal('estimated_hpp' in sbDetailBody, false);

        // Nonaktifkan componentOnlyProd -> kedua snackbox langsung hilang dari katalog publik (404)
        await fetch(`${baseUrl}/api/v1/products/${componentOnlyProd.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({ is_active: false, version: 1 }),
        });

        const sbBrokenAfter = await fetch(`${baseUrl}/api/v1/public/catalog/snackboxes/${sbBroken.id}`);
        assert.equal(sbBrokenAfter.status, 404);
    });

    it('CMS Generic Media Upload (POST /api/v1/media/upload): ADMIN/SUPERADMIN 201 (events/hero), >5MB 413, RBAC SPG 403, validasi folder & audit_logs', async () => {
        const owner = await createTestUser({ suffix: 'cms_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'cms_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'cms_spg', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        // Unauthenticated -> 401
        const unauthForm = new FormData();
        unauthForm.append('image', new Blob([WEBP_BYTES], { type: 'image/webp' }), 'hero.webp');
        unauthForm.append('folder', 'hero');
        const unauthRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN },
            body: unauthForm,
        });
        assert.equal(unauthRes.status, 401);

        // SPG -> 403
        const spgForm = new FormData();
        spgForm.append('image', new Blob([WEBP_BYTES], { type: 'image/webp' }), 'hero.webp');
        spgForm.append('folder', 'hero');
        const spgRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: spgSession.cookieHeader },
            body: spgForm,
        });
        assert.equal(spgRes.status, 403);

        // Invalid folder / path traversal / missing folder / unknown field -> 400
        const badFolderForm = new FormData();
        badFolderForm.append('image', new Blob([WEBP_BYTES], { type: 'image/webp' }), 'x.webp');
        badFolderForm.append('folder', '../products');
        const badFolderRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: badFolderForm,
        });
        assert.equal(badFolderRes.status, 400);

        const unknownFieldForm = new FormData();
        unknownFieldForm.append('image', new Blob([WEBP_BYTES], { type: 'image/webp' }), 'x.webp');
        unknownFieldForm.append('folder', 'hero');
        unknownFieldForm.append('extra', '1');
        const unknownFieldRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: unknownFieldForm,
        });
        assert.equal(unknownFieldRes.status, 400);

        // Bad magic bytes -> 400
        const spoofForm = new FormData();
        spoofForm.append('image', new Blob([PNG_BYTES], { type: 'image/webp' }), 'spoof.webp');
        spoofForm.append('folder', 'events');
        const spoofRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: spoofForm,
        });
        assert.equal(spoofRes.status, 400);

        // > 5 MB -> 413
        const bigForm = new FormData();
        bigForm.append('image', new Blob([Buffer.concat([WEBP_BYTES, Buffer.alloc(MAX_IMAGE_BYTES + 10)])], { type: 'image/webp' }), 'big.webp');
        bigForm.append('folder', 'events');
        const bigRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: bigForm,
        });
        assert.equal(bigRes.status, 413);

        // 3 MB WebP (between 2 MB and 5 MB) by ADMIN to folder=hero -> 201
        const webp3Mb = Buffer.concat([WEBP_BYTES, Buffer.alloc(3 * 1024 * 1024)]);
        const okAdminForm = new FormData();
        okAdminForm.append('image', new Blob([webp3Mb], { type: 'image/webp' }), 'hero3mb.webp');
        okAdminForm.append('folder', 'hero');
        const okAdminRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
            body: okAdminForm,
        });
        assert.equal(okAdminRes.status, 201);
        assert.equal(okAdminRes.headers.get('cache-control'), 'no-store');
        const okAdminBody = await okAdminRes.json();
        assert.equal(okAdminBody.data.media.folder, 'hero');
        assert.equal(okAdminBody.data.media.mime_type, 'image/webp');
        assert.equal(okAdminBody.data.media.size_bytes, webp3Mb.length);
        assert.ok(okAdminBody.data.media.url.startsWith('https://'));
        assert.ok(okAdminBody.data.media.public_id.includes('/hero/'));

        // SUPERADMIN to folder=events -> 201 + audit_logs
        const okOwnerForm = new FormData();
        okOwnerForm.append('image', new Blob([WEBP_BYTES], { type: 'image/webp' }), 'event.webp');
        okOwnerForm.append('folder', 'events');
        const okOwnerRes = await fetch(`${baseUrl}/api/v1/media/upload`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            body: okOwnerForm,
        });
        assert.equal(okOwnerRes.status, 201);
        const okOwnerBody = await okOwnerRes.json();
        assert.equal(okOwnerBody.data.media.folder, 'events');
        assert.ok(okOwnerBody.data.media.public_id.includes('/events/'));

        const { rows: auditRows } = await pool.query(
            `SELECT action, entity_type, after_data
             FROM public.audit_logs
             WHERE actor_id = ANY($1::uuid[]) AND action = 'CMS_MEDIA_UPLOADED'
             ORDER BY created_at ASC`,
            [[admin.id, owner.id]]
        );
        assert.equal(auditRows.length, 2);
        assert.equal(auditRows[0].entity_type, 'CMS_MEDIA');
        assert.equal(auditRows[0].after_data.folder, 'hero');
        assert.equal(auditRows[1].after_data.folder, 'events');
    });
});
