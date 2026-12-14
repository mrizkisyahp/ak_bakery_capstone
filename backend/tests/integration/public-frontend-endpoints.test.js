const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');

const { startTestServer, pool } = require('../helpers/testServer');
const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { createPublicContentReadRateLimiter } = require('../../src/middlewares/rateLimit.middleware');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_pub_fe_${Date.now()}`;

function deriveWebsiteSettingAuditEntityId(key) {
    const digest = createHash('sha256')
        .update(`ak_bakery:website_settings:${key}`, 'utf8')
        .digest();
    const bytes = Buffer.from(digest.subarray(0, 16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

describe('Integration: Public Frontend Endpoints (best-sellers, snackbox-items, events, faqs, hero_slides)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;

    const createdUserIds = [];
    const createdCategoryIds = [];
    const createdProductIds = [];
    const createdSnackboxIds = [];
    const createdChannelIds = [];
    const createdEventIds = [];
    const createdSaleIds = [];
    const createdFaqIds = [];
    const createdWebsiteSettingKeys = [];

    let ownerId;
    let ownerCookie;
    let adminCookie;
    let spgCookie;

    async function createTestUser({ suffix, role }) {
        const id = randomUUID();
        const username = `${TEST_PREFIX}_${suffix}`;
        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address,
                role, is_active, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false)`,
            [id, `User ${suffix}`, username, `${username}@example.test`, dummyHash, '08123456789', 'Depok', role]
        );
        createdUserIds.push(id);
        return id;
    }

    async function createSessionCookie(userId) {
        const rawToken = generateToken();
        const cookieName = loadAuthConfig().sessionCookieName;
        await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, $3)`,
            [userId, hashToken(rawToken), new Date(Date.now() + 30 * 60 * 1000)]
        );
        return `${cookieName}=${rawToken}`;
    }

    async function withActorTx(fn) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('app.current_actor_id', $1, true)", [ownerId]);
            const res = await fn(client);
            await client.query('COMMIT');
            return res;
        } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }

    async function apiJson(path, { method = 'GET', cookie, body } = {}) {
        const headers = {};
        if (cookie) headers.Cookie = cookie;
        if (method !== 'GET' && method !== 'HEAD') headers.Origin = ORIGIN;
        if (body !== undefined) headers['Content-Type'] = 'application/json';

        const res = await fetch(`${baseUrl}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const json = await res.json().catch(() => null);
        return { res, json };
    }

    async function cleanupFixtures() {
        if (createdSaleIds.length > 0) {
            await pool.query('DELETE FROM public.sale_items WHERE sale_id = ANY($1::uuid[])', [createdSaleIds]);
            await pool.query('DELETE FROM public.sales WHERE id = ANY($1::uuid[])', [createdSaleIds]);
        }

        if (createdSnackboxIds.length > 0) {
            await pool.query('DELETE FROM public.snackbox_images WHERE snackbox_id = ANY($1::uuid[])', [createdSnackboxIds]);
            await pool.query(
                `DELETE FROM public.snackbox_version_items
                 WHERE snackbox_version_id IN (
                     SELECT id FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])
                 )`,
                [createdSnackboxIds]
            );
            await pool.query('DELETE FROM public.snackbox_versions WHERE snackbox_id = ANY($1::uuid[])', [createdSnackboxIds]);
            await pool.query('DELETE FROM public.snackbox_items WHERE snackbox_id = ANY($1::uuid[])', [createdSnackboxIds]);
            await pool.query('DELETE FROM public.snackboxes WHERE id = ANY($1::uuid[])', [createdSnackboxIds]);
        }

        if (createdProductIds.length > 0) {
            await pool.query('DELETE FROM public.product_images WHERE product_id = ANY($1::uuid[])', [createdProductIds]);
            await pool.query('DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])', [createdProductIds]);
            await pool.query('DELETE FROM public.products WHERE id = ANY($1::uuid[])', [createdProductIds]);
        }

        if (createdCategoryIds.length > 0) {
            await pool.query('DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])', [createdCategoryIds]);
        }

        if (createdEventIds.length > 0) {
            await pool.query('DELETE FROM public.event_periods WHERE event_id = ANY($1::uuid[])', [createdEventIds]);
            await pool.query('DELETE FROM public.events WHERE id = ANY($1::uuid[])', [createdEventIds]);
        }

        if (createdChannelIds.length > 0) {
            await pool.query('DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])', [createdChannelIds]);
        }

        if (createdFaqIds.length > 0) {
            await pool.query('DELETE FROM public.faqs WHERE id = ANY($1::uuid[])', [createdFaqIds]);
        }

        if (createdWebsiteSettingKeys.length > 0) {
            const wsAuditIds = createdWebsiteSettingKeys.map((k) => deriveWebsiteSettingAuditEntityId(k));
            await pool.query(
                `DELETE FROM public.audit_logs
                 WHERE entity_type = 'WEBSITE_SETTING' AND entity_id = ANY($1::uuid[])`,
                [wsAuditIds]
            );
            await pool.query('DELETE FROM public.website_settings WHERE key = ANY($1::text[])', [createdWebsiteSettingKeys]);
        }

        if (createdUserIds.length > 0) {
            await pool.query('DELETE FROM public.audit_logs WHERE actor_id = ANY($1::uuid[])', [createdUserIds]);
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [createdUserIds]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [createdUserIds]);
        }
    }

    before(async () => {
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
        dummyHash = await hashPassword('StrongPass#2026');

        ownerId = await createTestUser({ suffix: 'owner', role: 'SUPERADMIN' });
        const adminId = await createTestUser({ suffix: 'admin', role: 'ADMIN' });
        const spgId = await createTestUser({ suffix: 'spg', role: 'SPG' });

        ownerCookie = await createSessionCookie(ownerId);
        adminCookie = await createSessionCookie(adminId);
        spgCookie = await createSessionCookie(spgId);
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

    it('1. GET /api/v1/public/catalog/best-sellers & snackbox-items menegakkan filter publik dan bebas data sensitif', async () => {
        const catId = randomUUID();
        createdCategoryIds.push(catId);
        await pool.query(
            `INSERT INTO public.product_categories (id, name, is_active) VALUES ($1, $2, true)`,
            [catId, `${TEST_PREFIX} Roti`]
        );

        const pTop1 = randomUUID();
        const pTop2 = randomUUID();
        const pStaleOld = randomUUID();
        const pVoidOnly = randomUUID();
        const pUnpublished = randomUUID();
        const pBundleOnly = randomUUID();
        const pInsidePublishedBox = randomUUID();
        const pInsideDraftBox = randomUUID();
        const pInsideBrokenBox = randomUUID();
        const pInactiveHelper = randomUUID();
        createdProductIds.push(
            pTop1,
            pTop2,
            pStaleOld,
            pVoidOnly,
            pUnpublished,
            pBundleOnly,
            pInsidePublishedBox,
            pInsideDraftBox,
            pInsideBrokenBox,
            pInactiveHelper
        );

        const insertProduct = async (id, name, { active = true, published = true, individual = true } = {}) => {
            await withActorTx(async (client) => {
                await client.query(
                    `INSERT INTO public.products (
                        id, product_category_id, name, retail_price, hpp,
                        is_active, can_sell_individually, description, composition, is_published
                     )
                     VALUES ($1, $2, $3, 12000.00, 5000.00, $4, $5, $6, $7, $8)`,
                    [id, catId, name, active, individual, `Deskripsi ${name}`, `Komposisi ${name}`, published]
                );
            });
        };

        await insertProduct(pTop1, `${TEST_PREFIX} A Top One`);
        await insertProduct(pTop2, `${TEST_PREFIX} B Top Two`);
        await insertProduct(pStaleOld, `${TEST_PREFIX} Z Stale Old`);
        await insertProduct(pVoidOnly, `${TEST_PREFIX} C Void Only`);
        await insertProduct(pUnpublished, `${TEST_PREFIX} D Unpublished`, { published: false });
        await insertProduct(pBundleOnly, `${TEST_PREFIX} E Lemper Khusus Box`, { individual: false });
        await insertProduct(pInsidePublishedBox, `${TEST_PREFIX} F Roti Paket Publik`);
        await insertProduct(pInsideDraftBox, `${TEST_PREFIX} G Roti Paket Draft`);
        await insertProduct(pInsideBrokenBox, `${TEST_PREFIX} H Roti Paket Broken`);
        await insertProduct(pInactiveHelper, `${TEST_PREFIX} I Nonaktif Helper`, { active: false });

        await pool.query(
            `INSERT INTO public.product_images (product_id, url, public_id, position, is_primary)
             VALUES ($1, $2, $3, 0, true)`,
            [pTop1, 'https://cdn.example.com/top1.webp', `${TEST_PREFIX}_top1`]
        );

        // Snackboxes: 1 published valid, 1 draft, 1 published containing inactive component (excluded by L-03)
        const sbPublished = randomUUID();
        const sbDraft = randomUUID();
        const sbBroken = randomUUID();
        createdSnackboxIds.push(sbPublished, sbDraft, sbBroken);
        await pool.query(
            `INSERT INTO public.snackboxes (id, name, packaging_cost, is_active, is_published)
             VALUES
                ($1, $2, 2000.00, true, true),
                ($3, $4, 2000.00, true, false),
                ($5, $6, 2000.00, true, true)`,
            [
                sbPublished,
                `${TEST_PREFIX} Box Publik`,
                sbDraft,
                `${TEST_PREFIX} Box Draft`,
                sbBroken,
                `${TEST_PREFIX} Box Broken`,
            ]
        );
        await pool.query(
            `INSERT INTO public.snackbox_items (snackbox_id, product_id, quantity)
             VALUES ($1, $2, 1), ($3, $4, 1), ($5, $6, 1), ($5, $7, 1)`,
            [
                sbPublished,
                pInsidePublishedBox,
                sbDraft,
                pInsideDraftBox,
                sbBroken,
                pInsideBrokenBox,
                pInactiveHelper,
            ]
        );

        // Sales channel + sales to test best-sellers ranking
        const chDirect = randomUUID();
        createdChannelIds.push(chDirect);
        await pool.query(
            `INSERT INTO public.sales_channels (id, name, channel_kind, is_active)
             VALUES ($1, $2, 'DIRECT', true)`,
            [chDirect, `${TEST_PREFIX} Direct`]
        );

        const sPosted1 = randomUUID();
        const sPosted2 = randomUUID();
        const sPostedOld = randomUUID();
        const sVoid = randomUUID();
        createdSaleIds.push(sPosted1, sPosted2, sPostedOld, sVoid);

        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, transaction_date, timing_basis, payment_method,
                total_amount, status, created_by
             )
             VALUES
                ($1, 'OWNER_MANUAL', $2, '2026-12-01', 'DATE_ONLY', 'TUNAI', 120000.00, 'POSTED', $3),
                ($4, 'OWNER_MANUAL', $2, '2026-12-02', 'DATE_ONLY', 'TUNAI', 60000.00, 'POSTED', $3),
                ($5, 'OWNER_MANUAL', $2, '2026-07-01', 'DATE_ONLY', 'TUNAI', 2400000.00, 'POSTED', $3)`,
            [sPosted1, chDirect, ownerId, sPosted2, sPostedOld]
        );
        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, transaction_date, timing_basis, payment_method,
                total_amount, status, created_by, voided_by, voided_at, void_reason
             )
             VALUES ($1, 'OWNER_MANUAL', $2, '2026-12-03', 'DATE_ONLY', 'TUNAI', 600000.00, 'VOID', $3, $3, now(), 'Batal')`,
            [sVoid, chDirect, ownerId]
        );

        await pool.query(
            `INSERT INTO public.sale_items (
                sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total, hpp_basis
             )
             VALUES
                ($1, $5, 10, 12000.00, 5000.00, 120000.00, 50000.00, 'CURRENT_MASTER'),
                ($2, $6, 5, 12000.00, 5000.00, 60000.00, 25000.00, 'CURRENT_MASTER'),
                ($3, $7, 200, 12000.00, 5000.00, 2400000.00, 1000000.00, 'CURRENT_MASTER'),
                ($4, $8, 50, 12000.00, 5000.00, 600000.00, 250000.00, 'CURRENT_MASTER'),
                ($1, $9, 99, 12000.00, 5000.00, 1188000.00, 495000.00, 'CURRENT_MASTER'),
                ($1, $10, 88, 12000.00, 5000.00, 1056000.00, 440000.00, 'CURRENT_MASTER')`,
            [sPosted1, sPosted2, sPostedOld, sVoid, pTop1, pTop2, pStaleOld, pVoidOnly, pUnpublished, pBundleOnly]
        );

        // Check best-sellers (default rolling 90-day window excludes 2026-07-01 sale)
        const bestRes = await apiJson('/api/v1/public/catalog/best-sellers?limit=4');
        assert.equal(bestRes.res.status, 200);
        assert.match(bestRes.res.headers.get('cache-control') || '', /\bno-store\b/i);
        assert.equal(bestRes.res.headers.get('pragma'), 'no-cache');
        const bestIds = bestRes.json.data.products.map((p) => p.id);
        assert.deepEqual(bestIds, [pTop1, pTop2]);
        assert.equal(bestRes.json.data.products[0].primary_image_url, 'https://cdn.example.com/top1.webp');
        for (const p of bestRes.json.data.products) {
            assert.equal('hpp' in p, false);
            assert.equal('total_sold' in p, false);
            assert.equal('revenue' in p, false);
        }

        const bestWideWindow = await apiJson('/api/v1/public/catalog/best-sellers?limit=4&window_days=180');
        assert.equal(bestWideWindow.res.status, 200);
        assert.deepEqual(
            bestWideWindow.json.data.products.map((p) => p.id),
            [pStaleOld, pTop1, pTop2]
        );

        const bestLimit1 = await apiJson('/api/v1/public/catalog/best-sellers?limit=1');
        assert.equal(bestLimit1.res.status, 200);
        assert.deepEqual(bestLimit1.json.data.products.map((p) => p.id), [pTop1]);

        const bestBadLimit = await apiJson('/api/v1/public/catalog/best-sellers?limit=11');
        assert.equal(bestBadLimit.res.status, 400);
        const bestBadWindowLow = await apiJson('/api/v1/public/catalog/best-sellers?window_days=6');
        assert.equal(bestBadWindowLow.res.status, 400);
        const bestBadWindowHigh = await apiJson('/api/v1/public/catalog/best-sellers?window_days=366');
        assert.equal(bestBadWindowHigh.res.status, 400);
        const bestUnknownParam = await apiJson('/api/v1/public/catalog/best-sellers?foo=1');
        assert.equal(bestUnknownParam.res.status, 400);

        // Check snackbox-items
        const sbItemsRes = await apiJson(`/api/v1/public/catalog/snackbox-items?search=${encodeURIComponent(TEST_PREFIX)}`);
        assert.equal(sbItemsRes.res.status, 200);
        assert.match(sbItemsRes.res.headers.get('cache-control') || '', /\bno-store\b/i);
        assert.equal(sbItemsRes.res.headers.get('pragma'), 'no-cache');
        const sbItemIds = sbItemsRes.json.data.items.map((item) => item.id);
        assert.deepEqual(sbItemIds, [pBundleOnly, pInsidePublishedBox]);
        for (const item of sbItemsRes.json.data.items) {
            assert.equal('hpp' in item, false);
            assert.equal('retail_price' in item, false);
            assert.equal('product_code' in item, false);
        }

        const sbBadParam = await apiJson('/api/v1/public/catalog/snackbox-items?extra=1');
        assert.equal(sbBadParam.res.status, 400);
    });

    it('2. GET /api/v1/public/events memfilter status publik, periods, & maks 2 top_products tanpa bocoran internal', async () => {
        const chEvent = randomUUID();
        createdChannelIds.push(chEvent);
        await pool.query(
            `INSERT INTO public.sales_channels (id, name, channel_kind, is_active)
             VALUES ($1, $2, 'EVENT', true)`,
            [chEvent, `${TEST_PREFIX} Event Channel`]
        );

        const catId = randomUUID();
        createdCategoryIds.push(catId);
        await pool.query(
            `INSERT INTO public.product_categories (id, name, is_active) VALUES ($1, $2, true)`,
            [catId, `${TEST_PREFIX} EventCat`]
        );

        const prodA = randomUUID();
        const prodB = randomUUID();
        const prodC = randomUUID();
        createdProductIds.push(prodA, prodB, prodC);
        await withActorTx(async (client) => {
            await client.query(
                `INSERT INTO public.products (id, product_category_id, name, retail_price, hpp, is_active, is_published)
                 VALUES
                    ($1, $4, 'Event Roti A', 10000.00, 4000.00, true, true),
                    ($2, $4, 'Event Roti B', 11000.00, 4000.00, true, true),
                    ($3, $4, 'Event Roti C Draft', 12000.00, 4000.00, true, false)`,
                [prodA, prodB, prodC, catId]
            );
        });
        await pool.query(
            `INSERT INTO public.product_images (product_id, url, public_id, position, is_primary)
             VALUES ($1, 'https://cdn.example.com/ev-a.webp', $2, 0, true)`,
            [prodA, `${TEST_PREFIX}_ev_a`]
        );

        const nowMs = Date.now();
        const evOngoing = randomUUID();
        const evUpcoming = randomUUID();
        const evCompleted = randomUUID();
        const evInactive = randomUUID();
        const evNoPeriod = randomUUID();
        const evUnpublished = randomUUID();
        createdEventIds.push(
            evOngoing,
            evUpcoming,
            evCompleted,
            evInactive,
            evNoPeriod,
            evUnpublished
        );

        await pool.query(
            `INSERT INTO public.events (id, name, description, image_url, is_active, is_published)
             VALUES
                ($1, $7, 'Sedang berlangsung', 'https://cdn.example.com/ongoing.webp', true, true),
                ($2, $8, 'Segera hadir', NULL, true, true),
                ($3, $9, 'Sudah selesai', 'https://cdn.example.com/completed.webp', true, true),
                ($4, $10, 'Nonaktif', NULL, false, true),
                ($5, $11, 'Tanpa periode', NULL, true, true),
                ($6, $12, 'Aktif belum publish', NULL, true, false)`,
            [
                evOngoing,
                evUpcoming,
                evCompleted,
                evInactive,
                evNoPeriod,
                evUnpublished,
                `${TEST_PREFIX} Bazar Ongoing`,
                `${TEST_PREFIX} Bazar Upcoming`,
                `${TEST_PREFIX} Bazar Completed`,
                `${TEST_PREFIX} Bazar Inactive`,
                `${TEST_PREFIX} Bazar NoPeriod`,
                `${TEST_PREFIX} Bazar Unpublished`,
            ]
        );

        const pOngoingPast = randomUUID();
        const pOngoingNow = randomUUID();
        const pUpcoming = randomUUID();
        const pCompleted = randomUUID();
        const pInactive = randomUUID();
        const pUnpublished = randomUUID();

        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES
                ($1, $2, $3, $4, 'Lokasi Lama'),
                ($5, $2, $6, $7, 'Lokasi Sekarang'),
                ($8, $9, $10, $11, 'Lokasi Mendatang'),
                ($12, $13, $14, $15, 'Lokasi Selesai'),
                ($16, $17, $6, $7, 'Lokasi Inactive'),
                ($18, $19, $6, $7, 'Lokasi Unpublished')`,
            [
                pOngoingPast,
                evOngoing,
                new Date(nowMs - 20 * 86400000).toISOString(),
                new Date(nowMs - 15 * 86400000).toISOString(),
                pOngoingNow,
                new Date(nowMs - 3600000).toISOString(),
                new Date(nowMs + 2 * 86400000).toISOString(),
                pUpcoming,
                evUpcoming,
                new Date(nowMs + 3 * 86400000).toISOString(),
                new Date(nowMs + 5 * 86400000).toISOString(),
                pCompleted,
                evCompleted,
                new Date(nowMs - 10 * 86400000).toISOString(),
                new Date(nowMs - 7 * 86400000).toISOString(),
                pInactive,
                evInactive,
                pUnpublished,
                evUnpublished,
            ]
        );

        // Add POSTED and VOID sales on completed event
        const sEvPosted = randomUUID();
        const sEvVoid = randomUUID();
        createdSaleIds.push(sEvPosted, sEvVoid);
        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, period_id, transaction_date, timing_basis, payment_method,
                total_amount, status, created_by
             )
             VALUES ($1, 'OWNER_MANUAL', $2, $3, '2026-11-28', 'DATE_ONLY', 'TUNAI', 52000.00, 'POSTED', $4)`,
            [sEvPosted, chEvent, pCompleted, ownerId]
        );
        await pool.query(
            `INSERT INTO public.sales (
                id, entry_mode, channel_id, period_id, transaction_date, timing_basis, payment_method,
                total_amount, status, created_by, voided_by, voided_at, void_reason
             )
             VALUES ($1, 'OWNER_MANUAL', $2, $3, '2026-11-28', 'DATE_ONLY', 'TUNAI', 90000.00, 'VOID', $4, $4, now(), 'Batal')`,
            [sEvVoid, chEvent, pCompleted, ownerId]
        );
        await pool.query(
            `INSERT INTO public.sale_items (
                sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total, hpp_basis
             )
             VALUES
                ($1, $3, 3, 10000.00, 4000.00, 30000.00, 12000.00, 'CURRENT_MASTER'),
                ($1, $4, 2, 11000.00, 4000.00, 22000.00, 8000.00, 'CURRENT_MASTER'),
                ($1, $5, 99, 12000.00, 4000.00, 1188000.00, 396000.00, 'CURRENT_MASTER'),
                ($2, $4, 20, 11000.00, 4000.00, 220000.00, 80000.00, 'CURRENT_MASTER')`,
            [sEvPosted, sEvVoid, prodA, prodB, prodC]
        );

        const allRes = await apiJson('/api/v1/public/events?status=all&limit=20');
        assert.equal(allRes.res.status, 200);
        assert.match(allRes.res.headers.get('cache-control') || '', /\bno-store\b/i);
        assert.equal(allRes.res.headers.get('pragma'), 'no-cache');
        assert.deepEqual(
            allRes.json.data.events.map((e) => [e.id, e.status]),
            [
                [evOngoing, 'ongoing'],
                [evUpcoming, 'upcoming'],
                [evCompleted, 'completed'],
            ]
        );

        const ongoingEvent = allRes.json.data.events[0];
        assert.equal(ongoingEvent.location, 'Lokasi Sekarang');
        assert.equal(ongoingEvent.periods.length, 2);
        assert.equal('version' in ongoingEvent, false);
        assert.equal('is_active' in ongoingEvent, false);
        assert.equal('is_published' in ongoingEvent, false);
        assert.equal('spg' in ongoingEvent, false);

        const completedRes = await apiJson('/api/v1/public/events?status=completed');
        assert.equal(completedRes.res.status, 200);
        assert.equal(completedRes.json.data.events.length, 1);
        const compEv = completedRes.json.data.events[0];
        assert.deepEqual(
            compEv.top_products.map((tp) => tp.id),
            [prodA, prodB]
        );
        assert.equal(compEv.top_products[0].primary_image_url, 'https://cdn.example.com/ev-a.webp');

        const activeRes = await apiJson('/api/v1/public/events?status=active');
        assert.equal(activeRes.res.status, 200);
        assert.deepEqual(activeRes.json.data.events.map((e) => e.id), [evOngoing, evUpcoming]);

        const badStatus = await apiJson('/api/v1/public/events?status=draft');
        assert.equal(badStatus.res.status, 400);
    });

    it('3. GET /api/v1/public/faqs hanya kembalikan FAQ aktif dengan tepat 3 field publik', async () => {
        const faqActive1 = randomUUID();
        const faqActive2 = randomUUID();
        const faqInactive = randomUUID();
        createdFaqIds.push(faqActive1, faqActive2, faqInactive);

        await pool.query(
            `INSERT INTO public.faqs (id, question, answer, is_active, created_at)
             VALUES
                ($1, 'Q1 Aktif', 'A1 Aktif', true, now() - interval '3 minute'),
                ($2, 'Q2 Aktif', 'A2 Aktif', true, now() - interval '2 minute'),
                ($3, 'Q3 Nonaktif', 'A3 Nonaktif', false, now() - interval '1 minute')`,
            [faqActive1, faqActive2, faqInactive]
        );

        const res = await apiJson('/api/v1/public/faqs?limit=10');
        assert.equal(res.res.status, 200);
        assert.match(res.res.headers.get('cache-control') || '', /\bno-store\b/i);
        assert.equal(res.res.headers.get('pragma'), 'no-cache');
        assert.deepEqual(res.json.data.faqs.map((f) => f.id), [faqActive1, faqActive2]);
        for (const faq of res.json.data.faqs) {
            assert.deepEqual(Object.keys(faq).sort(), ['answer', 'id', 'question']);
        }

        const limited = await apiJson('/api/v1/public/faqs?limit=1');
        assert.equal(limited.res.status, 200);
        assert.equal(limited.json.data.faqs.length, 1);

        const badLimit = await apiJson('/api/v1/public/faqs?limit=51');
        assert.equal(badLimit.res.status, 400);
        const badQuery = await apiJson('/api/v1/public/faqs?is_active=false');
        assert.equal(badQuery.res.status, 400);
    });

    it('4. PUT /api/v1/website-settings/hero_slides & GET /api/v1/public/website-settings/hero_slides', async () => {
        const spgDenied = await apiJson('/api/v1/website-settings/hero_slides', {
            method: 'PUT',
            cookie: spgCookie,
            body: { value: { slides: [] } },
        });
        assert.equal(spgDenied.res.status, 403);

        const badDup = await apiJson('/api/v1/website-settings/hero_slides', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                value: {
                    slides: [
                        { id: 's1', image_url: 'https://cdn.example.com/1.webp', alt: 'Satu' },
                        { id: 's1', image_url: 'https://cdn.example.com/2.webp', alt: 'Dua' },
                    ],
                },
            },
        });
        assert.equal(badDup.res.status, 400);

        const badUrl = await apiJson('/api/v1/website-settings/hero_slides', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                value: {
                    slides: [{ id: 's1', image_url: 'javascript:alert(1)', alt: 'XSS' }],
                },
            },
        });
        assert.equal(badUrl.res.status, 400);

        const badUnknown = await apiJson('/api/v1/website-settings/hero_slides', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                value: {
                    slides: [
                        {
                            id: 's1',
                            image_url: 'https://cdn.example.com/1.webp',
                            alt: 'Unknown',
                            updated_at: '2026-12-14T00:00:00.000Z',
                        },
                    ],
                },
            },
        });
        assert.equal(badUnknown.res.status, 400);

        const created = await apiJson('/api/v1/website-settings/hero_slides', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                value: {
                    slides: [
                        {
                            id: 'poster-2',
                            title: 'Promo Roti Manis',
                            image_url: 'https://cdn.example.com/hero-2.webp',
                            alt: 'Poster Promo Roti Manis',
                            sort_order: 2,
                            is_published: true,
                        },
                        {
                            id: 'poster-draft',
                            title: 'Draft Tersembunyi',
                            image_url: 'https://cdn.example.com/hero-draft.webp',
                            alt: 'Draft Banner',
                            sort_order: 1,
                            is_published: false,
                        },
                        {
                            id: 'poster-1',
                            title: 'Promo Snack Box',
                            image_url: 'https://cdn.example.com/hero-1.webp',
                            alt: 'Poster Promo Snack Box AK Bakery',
                            sort_order: 1,
                            is_published: true,
                        },
                    ],
                },
            },
        });
        assert.equal(created.res.status, 201);
        createdWebsiteSettingKeys.push('hero_slides');
        assert.equal(created.json.data.setting.version, 1);
        assert.equal(created.json.data.setting.value.slides.length, 3);

        const adminGet = await apiJson('/api/v1/website-settings/hero_slides', {
            cookie: adminCookie,
        });
        assert.equal(adminGet.res.status, 200);
        assert.equal(adminGet.json.data.setting.value.slides.length, 3);

        const pubGet = await apiJson('/api/v1/public/website-settings/hero_slides');
        assert.equal(pubGet.res.status, 200);
        assert.equal(pubGet.json.data.setting.key, 'hero_slides');
        assert.deepEqual(
            pubGet.json.data.setting.value.slides.map((s) => s.id),
            ['poster-1', 'poster-2']
        );
        assert.equal(pubGet.json.data.setting.value.slides[0].title, 'Promo Snack Box');
        assert.equal(pubGet.json.data.setting.version, undefined);

        const pubList = await apiJson('/api/v1/public/website-settings');
        assert.equal(pubList.res.status, 200);
        const heroInList = pubList.json.data.settings.find((s) => s.key === 'hero_slides');
        assert.ok(heroInList);
        assert.deepEqual(
            heroInList.value.slides.map((s) => s.id),
            ['poster-1', 'poster-2']
        );
    });

    it('5. Seluruh route publik katalog, events, & faqs menegakkan rate limiter 429 + Retry-After + no-store', async () => {
        const targetPaths = [
            '/api/v1/public/catalog/categories',
            '/api/v1/public/catalog/products',
            '/api/v1/public/catalog/best-sellers',
            '/api/v1/public/catalog/snackboxes',
            '/api/v1/public/catalog/snackbox-items',
            '/api/v1/public/events',
            '/api/v1/public/faqs',
        ];
        const limitedApp = app.createApp({
            db: pool,
            publicContentReadRateLimiter: createPublicContentReadRateLimiter({
                windowMs: 60000,
                maxPerKey: targetPaths.length,
                maxPerIp: targetPaths.length,
                onBlocked: () => {},
            }),
        });
        assert.ok(limitedApp.locals.publicContentReadRateLimiter);

        const limitedServer = await startTestServer(limitedApp);
        try {

            for (const p of targetPaths) {
                const res = await fetch(`${limitedServer.baseUrl}${p}`);
                assert.equal(res.status, 200, `${p} panggilan pertama harus 200`);
                assert.match(res.headers.get('cache-control') || '', /\bno-store\b/i);
            }

            for (const p of targetPaths) {
                const res = await fetch(`${limitedServer.baseUrl}${p}`);
                assert.equal(res.status, 429, `${p} harus diblokir 429 setelah kuota habis`);
                assert.ok(Number(res.headers.get('retry-after')) >= 1);
                assert.match(res.headers.get('cache-control') || '', /\bno-store\b/i);
                const body = await res.json();
                assert.equal(body.status, 'fail');
            }
        } finally {
            await limitedServer.close();
            await limitedApp.shutdown();
        }
    });
});
