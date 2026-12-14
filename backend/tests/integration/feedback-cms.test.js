const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadFeedbackConfig } = require('../../src/config/feedback.config');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { deriveWebsiteSettingAuditEntityId } = require('../../src/services/websiteSetting.service');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_fb_${Date.now()}`;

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
            const matched = rows.some((r) => r.blocking_pids.includes(expectedBlockerPid));
            if (matched) {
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

describe('Slice 18 Integration: Event QR Feedback, Moderation, Website CMS & PG Races', () => {
    let baseUrl;
    let closeMainServer;
    let authConfig;

    let ownerUserId;
    let adminUserId;
    let spgUserId;
    let ownerCookie;
    let adminCookie;
    let spgCookie;

    let eventId;
    let activePeriodId;
    let scheduledPeriodId;
    let expiredPeriodId;

    let activeLinkId;
    let activePublicCode;
    let scheduledLinkId;
    let scheduledPublicCode;
    let expiredLinkId;
    let expiredPublicCode;

    let qrFeedbackId;
    let generalFeedbackId;

    const createdUserIds = [];
    const createdEventIds = [];
    const createdPeriodIds = [];
    const createdFeedbackLinkIds = [];
    const createdFeedbackIds = [];
    const createdWebsiteSettingKeys = [];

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
                'Jl. Test AK Bakery No. 1',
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

    async function apiJson(path, { method = 'GET', cookie, body, origin = ORIGIN, headers = {} } = {}) {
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
        const res = await fetch(`${baseUrl}${path}`, {
            method,
            headers: reqHeaders,
            body: payload,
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
        adminUserId = admin.userId;
        adminCookie = admin.cookie;

        const spg = await seedUserWithSession('SPG', 'spg');
        spgUserId = spg.userId;
        spgCookie = spg.cookie;

        eventId = randomUUID();
        await pool.query(
            `INSERT INTO public.events (id, name, description, is_active)
             VALUES ($1, $2, 'Event Bazaar Test', true)`,
            [eventId, `${TEST_PREFIX} Bazaar`]
        );
        createdEventIds.push(eventId);

        activePeriodId = randomUUID();
        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, now() - interval '2 hours', now() + interval '1 day', 'Mall Cinere')`,
            [activePeriodId, eventId]
        );
        createdPeriodIds.push(activePeriodId);

        scheduledPeriodId = randomUUID();
        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, now() + interval '2 hours', now() + interval '2 days', 'Depok Plaza')`,
            [scheduledPeriodId, eventId]
        );
        createdPeriodIds.push(scheduledPeriodId);

        expiredPeriodId = randomUUID();
        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, now() - interval '3 days', now() - interval '2 hours', 'Margonda Hall')`,
            [expiredPeriodId, eventId]
        );
        createdPeriodIds.push(expiredPeriodId);
    });

    afterEach(async () => {
        while (activeRaceCleanupFns.length > 0) {
            const fn = activeRaceCleanupFns.pop();
            await fn().catch(() => {});
        }
    });

    after(async () => {
        try {
            if (
                createdFeedbackIds.length > 0 ||
                createdFeedbackLinkIds.length > 0 ||
                createdPeriodIds.length > 0
            ) {
                await pool.query(
                    `DELETE FROM public.feedbacks
                     WHERE id = ANY($1::uuid[])
                        OR feedback_link_id = ANY($2::uuid[])
                        OR period_id = ANY($3::uuid[])`,
                    [createdFeedbackIds, createdFeedbackLinkIds, createdPeriodIds]
                );
            }
            if (createdFeedbackLinkIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.feedback_links
                     WHERE id = ANY($1::uuid[]) OR period_id = ANY($2::uuid[])`,
                    [createdFeedbackLinkIds, createdPeriodIds]
                );
            }
            if (createdWebsiteSettingKeys.length > 0) {
                await pool.query(`DELETE FROM public.website_settings WHERE key = ANY($1::text[])`, [
                    createdWebsiteSettingKeys,
                ]);
            }
            if (createdPeriodIds.length > 0) {
                await pool.query(`DELETE FROM public.event_periods WHERE id = ANY($1::uuid[])`, [
                    createdPeriodIds,
                ]);
            }
            if (createdEventIds.length > 0) {
                await pool.query(`DELETE FROM public.events WHERE id = ANY($1::uuid[])`, [
                    createdEventIds,
                ]);
            }

            const settingEntityIds = createdWebsiteSettingKeys.map((k) =>
                deriveWebsiteSettingAuditEntityId(k)
            );
            const allAuditEntityIds = [
                ...createdFeedbackLinkIds,
                ...createdFeedbackIds,
                ...createdEventIds,
                ...createdPeriodIds,
                ...settingEntityIds,
            ];
            if (allAuditEntityIds.length > 0 || createdUserIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.audit_logs
                     WHERE entity_id = ANY($1::uuid[])
                        OR actor_id = ANY($2::uuid[])`,
                    [allAuditEntityIds, createdUserIds]
                );
            }
            if (createdUserIds.length > 0) {
                await pool.query(`DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])`, [
                    createdUserIds,
                ]);
                await pool.query(`DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [
                    createdUserIds,
                ]);
            }
        } finally {
            try {
                await closeMainServer();
            } finally {
                await pool.end();
            }
        }
    });

    it('1. RBAC D2 & pre-validasi: feedback-links ADMIN & SUPERADMIN (SPG 403), ADMIN boleh moderasi/CMS tapi dilarang DELETE feedback & include_deleted', async () => {
        const unauthLinks = await apiJson('/api/v1/feedback-links');
        assert.equal(unauthLinks.res.status, 401);

        const adminGetLinks = await apiJson('/api/v1/feedback-links', { cookie: adminCookie });
        assert.equal(adminGetLinks.res.status, 200);

        const spgGetLinks = await apiJson('/api/v1/feedback-links', { cookie: spgCookie });
        assert.equal(spgGetLinks.res.status, 403);

        const spgPostLink = await apiJson('/api/v1/feedback-links', {
            method: 'POST',
            cookie: spgCookie,
            body: { period_id: activePeriodId },
        });
        assert.equal(spgPostLink.res.status, 403);

        const spgGetLinkDetailPreVal = await apiJson('/api/v1/feedback-links/not-a-uuid', {
            cookie: spgCookie,
        });
        assert.equal(spgGetLinkDetailPreVal.res.status, 403);

        const spgRevokeLinkPreVal = await apiJson('/api/v1/feedback-links/not-a-uuid/revoke', {
            method: 'POST',
            cookie: spgCookie,
        });
        assert.equal(spgRevokeLinkPreVal.res.status, 403);

        const spgListFeedbacks = await apiJson('/api/v1/feedbacks', { cookie: spgCookie });
        assert.equal(spgListFeedbacks.res.status, 403);

        const adminIncludeDeleted = await apiJson('/api/v1/feedbacks?include_deleted=true', {
            cookie: adminCookie,
        });
        assert.equal(adminIncludeDeleted.res.status, 403);

        const adminDeletePreValidation = await apiJson('/api/v1/feedbacks/not-a-uuid', {
            method: 'DELETE',
            cookie: adminCookie,
        });
        assert.equal(adminDeletePreValidation.res.status, 403);

        const spgSettings = await apiJson('/api/v1/website-settings', { cookie: spgCookie });
        assert.equal(spgSettings.res.status, 403);

        const spgPutSetting = await apiJson('/api/v1/website-settings/brand_profile', {
            method: 'PUT',
            cookie: spgCookie,
            body: { value: { brand_name: 'Blocked' } },
        });
        assert.equal(spgPutSetting.res.status, 403);
    });

    it('2. Lifecycle QR feedback_links & public GET metadata (unguessable, no-store, no internal IDs)', async () => {
        const expiredCreate = await apiJson('/api/v1/feedback-links', {
            method: 'POST',
            cookie: ownerCookie,
            body: { period_id: expiredPeriodId },
        });
        assert.equal(expiredCreate.res.status, 400);

        const activeCreate = await apiJson('/api/v1/feedback-links', {
            method: 'POST',
            cookie: ownerCookie,
            body: { period_id: activePeriodId },
        });
        assert.equal(activeCreate.res.status, 201);
        const activeLink = activeCreate.json.data.feedback_link;
        activeLinkId = activeLink.id;
        activePublicCode = activeLink.public_code;
        createdFeedbackLinkIds.push(activeLinkId);
        assert.ok(activePublicCode.length >= 32);
        assert.equal(activeLink.status, 'ACTIVE');
        assert.equal(activeLink.is_accepting_feedback, true);
        assert.ok(typeof activeLink.created_by_name === 'string' && activeLink.created_by_name.length > 0);

        const dupCreate = await apiJson('/api/v1/feedback-links', {
            method: 'POST',
            cookie: ownerCookie,
            body: { period_id: activePeriodId },
        });
        assert.equal(dupCreate.res.status, 409);

        const scheduledCreate = await apiJson('/api/v1/feedback-links', {
            method: 'POST',
            cookie: adminCookie,
            body: { period_id: scheduledPeriodId },
        });
        assert.equal(scheduledCreate.res.status, 201);
        scheduledLinkId = scheduledCreate.json.data.feedback_link.id;
        scheduledPublicCode = scheduledCreate.json.data.feedback_link.public_code;
        createdFeedbackLinkIds.push(scheduledLinkId);
        assert.equal(scheduledCreate.json.data.feedback_link.status, 'SCHEDULED');

        const adminGetDetail = await apiJson(`/api/v1/feedback-links/${scheduledLinkId}`, {
            cookie: adminCookie,
        });
        assert.equal(adminGetDetail.res.status, 200);
        assert.equal(adminGetDetail.json.data.feedback_link.id, scheduledLinkId);

        const { rows: linkAuditRows } = await pool.query(
            `SELECT after_data FROM public.audit_logs
             WHERE entity_type = 'FEEDBACK_LINK' AND entity_id = $1 AND action = 'FEEDBACK_LINK_CREATED'`,
            [activeLinkId]
        );
        assert.equal(linkAuditRows.length, 1);
        assert.equal(linkAuditRows[0].after_data.public_code, undefined);

        const badPublic = await apiJson('/api/v1/public/feedback-links/bad!');
        assert.equal(badPublic.res.status, 404);

        const unknownPublic = await apiJson('/api/v1/public/feedback-links/NonExistentCode_1234567890');
        assert.equal(unknownPublic.res.status, 404);

        const pubActive = await apiJson(`/api/v1/public/feedback-links/${activePublicCode}`);
        assert.equal(pubActive.res.status, 200);
        assert.equal(pubActive.res.headers.get('cache-control'), 'no-store');
        assert.equal(pubActive.res.headers.get('pragma'), 'no-cache');
        const dto = pubActive.json.data.feedback_link;
        assert.equal(dto.id, undefined);
        assert.equal(dto.period_id, undefined);
        assert.equal(dto.event_id, undefined);
        assert.equal(dto.created_by, undefined);
        assert.equal(dto.status, 'ACTIVE');
        assert.equal(dto.is_accepting_feedback, true);
        assert.equal(dto.locked_source_text, `Event: ${TEST_PREFIX} Bazaar (Mall Cinere)`);

        const pubScheduled = await apiJson(`/api/v1/public/feedback-links/${scheduledPublicCode}`);
        assert.equal(pubScheduled.res.status, 200);
        assert.equal(pubScheduled.json.data.feedback_link.status, 'SCHEDULED');
        assert.equal(pubScheduled.json.data.feedback_link.is_accepting_feedback, false);
    });

    it('3. Submit feedback publik QR & umum, validasi 415/400/410, dan daftar publik hanya PUBLISHED', async () => {
        const badContentType = await fetch(`${baseUrl}/api/v1/public/feedbacks`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'text/plain',
            },
            body: 'hello',
        });
        assert.equal(badContentType.status, 415);

        const injectedStatus = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                customer_name: 'Hacker',
                rating: 5,
                review: 'Auto publish',
                source_text: 'Instagram',
                publication_status: 'PUBLISHED',
            },
        });
        assert.equal(injectedStatus.res.status, 400);

        const qrWithCustomSource = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                public_code: activePublicCode,
                customer_name: 'Sari',
                rating: 5,
                review: 'Enak sekali',
                source_text: 'Instagram',
            },
        });
        assert.equal(qrWithCustomSource.res.status, 400);

        const submitScheduled = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                public_code: scheduledPublicCode,
                customer_name: 'Sari',
                rating: 5,
                review: 'Belum mulai',
            },
        });
        assert.equal(submitScheduled.res.status, 400);

        const submitQr = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                public_code: activePublicCode,
                customer_name: '  Rina Dewi ',
                organization: '  PT Maju Bersama  ',
                rating: 5,
                review: 'Croissant-nya renyah dan wangi butter.',
            },
        });
        assert.equal(submitQr.res.status, 201);
        qrFeedbackId = submitQr.json.data.feedback.id;
        createdFeedbackIds.push(qrFeedbackId);
        assert.equal(submitQr.json.data.feedback.organization, 'PT Maju Bersama');
        assert.equal(submitQr.json.data.feedback.source_text, `Event: ${TEST_PREFIX} Bazaar (Mall Cinere)`);
        assert.equal(submitQr.json.data.feedback.publication_status, 'PENDING');
        assert.equal(submitQr.json.data.feedback.is_event_feedback, true);
        assert.equal(submitQr.json.data.feedback.period_id, undefined);
        assert.equal(submitQr.json.data.feedback.version, undefined);

        const submitGeneral = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                customer_name: 'Budi Santoso',
                rating: 3,
                review: 'Roti sobeknya enak, antrean agak ramai.',
                source_text: 'Instagram',
            },
        });
        assert.equal(submitGeneral.res.status, 201);
        generalFeedbackId = submitGeneral.json.data.feedback.id;
        createdFeedbackIds.push(generalFeedbackId);
        assert.equal(submitGeneral.json.data.feedback.organization, null);
        assert.equal(submitGeneral.json.data.feedback.source_text, 'Instagram');
        assert.equal(submitGeneral.json.data.feedback.is_event_feedback, false);

        const searchByOrg = await apiJson('/api/v1/feedbacks?search=Maju%20Bersama', {
            cookie: adminCookie,
        });
        assert.equal(searchByOrg.res.status, 200);
        assert.equal(searchByOrg.json.data.feedbacks.length, 1);
        assert.equal(searchByOrg.json.data.feedbacks[0].id, qrFeedbackId);
        assert.equal(searchByOrg.json.data.feedbacks[0].organization, 'PT Maju Bersama');

        const pubBeforeMod = await apiJson('/api/v1/public/feedbacks');
        assert.equal(pubBeforeMod.res.status, 200);
        assert.equal(pubBeforeMod.json.data.feedbacks.length, 0);
        assert.equal(pubBeforeMod.json.data.summary.total_published, 0);
        assert.equal(pubBeforeMod.json.data.summary.average_rating, null);

        expiredLinkId = randomUUID();
        expiredPublicCode = `expired_code_${Date.now()}_abcdef`;
        await pool.query(
            `INSERT INTO public.feedback_links (id, period_id, public_code, created_by)
             VALUES ($1, $2, $3, $4)`,
            [expiredLinkId, expiredPeriodId, expiredPublicCode, ownerUserId]
        );
        createdFeedbackLinkIds.push(expiredLinkId);

        const pubExpiredMeta = await apiJson(`/api/v1/public/feedback-links/${expiredPublicCode}`);
        assert.equal(pubExpiredMeta.res.status, 200);
        assert.equal(pubExpiredMeta.json.data.feedback_link.status, 'EXPIRED');

        const submitExpired = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                public_code: expiredPublicCode,
                customer_name: 'Terlambat',
                rating: 4,
                review: 'Sudah tutup',
            },
        });
        assert.equal(submitExpired.res.status, 410);

        const revokeScheduled = await apiJson(`/api/v1/feedback-links/${scheduledLinkId}/revoke`, {
            method: 'POST',
            cookie: adminCookie,
            body: { reason: 'QR salah lokasi' },
        });
        assert.equal(revokeScheduled.res.status, 200);
        assert.equal(revokeScheduled.json.data.feedback_link.status, 'REVOKED');

        const revokeAgain = await apiJson(`/api/v1/feedback-links/${scheduledLinkId}/revoke`, {
            method: 'POST',
            cookie: ownerCookie,
        });
        assert.equal(revokeAgain.res.status, 409);

        const submitRevoked = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                public_code: scheduledPublicCode,
                customer_name: 'Sari',
                rating: 5,
                review: 'Dicoba setelah revoke',
            },
        });
        assert.equal(submitRevoked.res.status, 410);
    });

    it('4. Rate limiter POST /public/feedbacks mengembalikan 429 + Retry-After per IP+code (anti global QR DoS) & guard events.is_active', async () => {
        const limitedApp = appModule.createApp({
            authConfig: {
                ...authConfig,
                trustProxy: 1,
            },
            feedbackConfig: {
                ...loadFeedbackConfig({}),
                submitRateLimitWindowMs: 60000,
                submitRateLimitMax: 2,
                submitRateLimitIpMax: 5,
            },
        });
        const limitedServer = await new Promise((resolve) => {
            const s = limitedApp.listen(0, '127.0.0.1', () => resolve(s));
        });
        const addr = limitedServer.address();
        const limitedUrl = `http://127.0.0.1:${addr.port}`;

        try {
            const sendFromIp = (ip) =>
                fetch(`${limitedUrl}/api/v1/public/feedbacks`, {
                    method: 'POST',
                    headers: {
                        Origin: ORIGIN,
                        'Content-Type': 'application/json',
                        'X-Forwarded-For': ip,
                    },
                    body: JSON.stringify({
                        public_code: scheduledPublicCode,
                        customer_name: 'Limiter',
                        rating: 5,
                        review: 'Test rate limit',
                    }),
                });
            const r1 = await sendFromIp('203.0.113.50');
            const r2 = await sendFromIp('203.0.113.50');
            const r3 = await sendFromIp('203.0.113.50');
            assert.equal(r1.status, 410);
            assert.equal(r2.status, 410);
            assert.equal(r3.status, 429);
            assert.ok(Number(r3.headers.get('retry-after')) >= 1);

            // Pengunjung sah dari IP lain pada public_code yang sama tetap dilayani (410, bukan 429)
            const rOtherVisitor = await sendFromIp('203.0.113.51');
            assert.equal(rOtherVisitor.status, 410);
        } finally {
            await closeServer(limitedServer);
        }

        // Guard events.is_active: nonaktif blokir create link baru (400), metadata -> INACTIVE, submit -> 410
        const inactiveEventId = randomUUID();
        const inactivePeriodId = randomUUID();
        const activeThenInactivePeriodId = randomUUID();
        createdEventIds.push(inactiveEventId);
        createdPeriodIds.push(inactivePeriodId, activeThenInactivePeriodId);

        await pool.query(
            `INSERT INTO public.events (id, name, description, is_active)
             VALUES ($1, $2, 'Event akan dinonaktifkan', true)`,
            [inactiveEventId, `${TEST_PREFIX} Toggle Event`]
        );
        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, now() - interval '1 hour', now() + interval '1 day', 'Stand A'),
                    ($3, $2, now() - interval '1 hour', now() + interval '1 day', 'Stand B')`,
            [activeThenInactivePeriodId, inactiveEventId, inactivePeriodId]
        );

        const createdLinkForToggle = await apiJson('/api/v1/feedback-links', {
            method: 'POST',
            cookie: ownerCookie,
            body: { period_id: activeThenInactivePeriodId },
        });
        assert.equal(createdLinkForToggle.res.status, 201);
        createdFeedbackLinkIds.push(createdLinkForToggle.json.data.feedback_link.id);
        const toggleCode = createdLinkForToggle.json.data.feedback_link.public_code;

        await pool.query(`UPDATE public.events SET is_active = false WHERE id = $1`, [
            inactiveEventId,
        ]);

        const createOnInactiveEvent = await apiJson('/api/v1/feedback-links', {
            method: 'POST',
            cookie: ownerCookie,
            body: { period_id: inactivePeriodId },
        });
        assert.equal(createOnInactiveEvent.res.status, 400);

        const pubInactiveMeta = await apiJson(`/api/v1/public/feedback-links/${toggleCode}`);
        assert.equal(pubInactiveMeta.res.status, 200);
        assert.equal(pubInactiveMeta.json.data.feedback_link.status, 'INACTIVE');
        assert.equal(pubInactiveMeta.json.data.feedback_link.is_accepting_feedback, false);

        const submitOnInactiveEvent = await apiJson('/api/v1/public/feedbacks', {
            method: 'POST',
            body: {
                public_code: toggleCode,
                customer_name: 'Pengunjung',
                rating: 4,
                review: 'Event sudah nonaktif',
            },
        });
        assert.equal(submitOnInactiveEvent.res.status, 410);
    });

    it('5. Moderasi ADMIN/SUPERADMIN, daftar publik + summary, soft delete SUPERADMIN, dan audit bebas PII', async () => {
        const editReviewAttempt = await apiJson(`/api/v1/feedbacks/${qrFeedbackId}/moderation`, {
            method: 'PATCH',
            cookie: adminCookie,
            body: { version: 1, publication_status: 'PUBLISHED', review: 'Diedit paksa' },
        });
        assert.equal(editReviewAttempt.res.status, 400);

        const adminPublish = await apiJson(`/api/v1/feedbacks/${qrFeedbackId}/moderation`, {
            method: 'PATCH',
            cookie: adminCookie,
            body: { version: 1, publication_status: 'PUBLISHED' },
        });
        assert.equal(adminPublish.res.status, 200);
        assert.equal(adminPublish.json.data.feedback.version, 2);
        assert.equal(adminPublish.json.data.feedback.moderated_by, adminUserId);

        const noopMod = await apiJson(`/api/v1/feedbacks/${qrFeedbackId}/moderation`, {
            method: 'PATCH',
            cookie: adminCookie,
            body: { version: 2, publication_status: 'PUBLISHED' },
        });
        assert.equal(noopMod.res.status, 400);

        const staleMod = await apiJson(`/api/v1/feedbacks/${qrFeedbackId}/moderation`, {
            method: 'PATCH',
            cookie: adminCookie,
            body: { version: 1, publication_status: 'HIDDEN' },
        });
        assert.equal(staleMod.res.status, 409);
        assert.equal(staleMod.json.code, 'STALE_VERSION');

        const ownerPublishGeneral = await apiJson(`/api/v1/feedbacks/${generalFeedbackId}/moderation`, {
            method: 'PATCH',
            cookie: ownerCookie,
            body: { version: 1, publication_status: 'PUBLISHED' },
        });
        assert.equal(ownerPublishGeneral.res.status, 200);

        const pubAll = await apiJson('/api/v1/public/feedbacks');
        assert.equal(pubAll.res.status, 200);
        assert.equal(pubAll.json.data.feedbacks.length, 2);
        assert.equal(pubAll.json.data.summary.total_published, 2);
        assert.equal(pubAll.json.data.summary.average_rating, 4);
        assert.equal(pubAll.json.data.feedbacks[0].moderated_by, undefined);
        assert.equal(pubAll.json.data.feedbacks[0].version, undefined);

        const pubRating5 = await apiJson('/api/v1/public/feedbacks?rating=5');
        assert.equal(pubRating5.res.status, 200);
        assert.equal(pubRating5.json.data.feedbacks.length, 1);
        assert.equal(pubRating5.json.data.summary.total_published, 2);

        const softDeleteGeneral = await apiJson(`/api/v1/feedbacks/${generalFeedbackId}?version=2`, {
            method: 'DELETE',
            cookie: ownerCookie,
        });
        assert.equal(softDeleteGeneral.res.status, 200);
        assert.ok(softDeleteGeneral.json.data.feedback.deleted_at);
        assert.equal(softDeleteGeneral.json.data.feedback.version, 3);
        assert.ok(typeof softDeleteGeneral.json.data.feedback.moderated_by_name === 'string');

        const adminGetDeleted = await apiJson(`/api/v1/feedbacks/${generalFeedbackId}`, {
            cookie: adminCookie,
        });
        assert.equal(adminGetDeleted.res.status, 404);

        const ownerIncludeDeleted = await apiJson('/api/v1/feedbacks?include_deleted=true', {
            cookie: ownerCookie,
        });
        assert.equal(ownerIncludeDeleted.res.status, 200);
        assert.ok(
            ownerIncludeDeleted.json.data.feedbacks.some((f) => f.id === generalFeedbackId)
        );

        const modDeleted = await apiJson(`/api/v1/feedbacks/${generalFeedbackId}/moderation`, {
            method: 'PATCH',
            cookie: ownerCookie,
            body: { version: 3, publication_status: 'HIDDEN' },
        });
        assert.equal(modDeleted.res.status, 409);

        const pubAfterDelete = await apiJson('/api/v1/public/feedbacks');
        assert.equal(pubAfterDelete.res.status, 200);
        assert.equal(pubAfterDelete.json.data.feedbacks.length, 1);
        assert.equal(pubAfterDelete.json.data.summary.total_published, 1);
        assert.equal(pubAfterDelete.json.data.summary.average_rating, 5);

        const { rows: fbAuditRows } = await pool.query(
            `SELECT action, before_data, after_data FROM public.audit_logs
             WHERE entity_type = 'FEEDBACK' AND entity_id = ANY($1::uuid[])`,
            [[qrFeedbackId, generalFeedbackId]]
        );
        assert.ok(fbAuditRows.length >= 3);
        for (const row of fbAuditRows) {
            assert.equal(row.after_data?.customer_name, undefined);
            assert.equal(row.after_data?.review, undefined);
            assert.equal(row.after_data?.source_text, undefined);
        }
    });

    it('6. Website CMS Settings (whitelist 5 key, optimistic lock, JSONB schema, public DTO, & Range Mutation Guard)', async () => {
        const unknownPut = await apiJson('/api/v1/website-settings/secret_tokens', {
            method: 'PUT',
            cookie: ownerCookie,
            body: { value: { token: '123' } },
        });
        assert.equal(unknownPut.res.status, 400);

        const badUrl = await apiJson('/api/v1/website-settings/announcement_banner', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                value: {
                    is_active: false,
                    cta_url: 'javascript:alert(1)',
                },
            },
        });
        assert.equal(badUrl.res.status, 400);

        const versionOnMissing = await apiJson('/api/v1/website-settings/brand_profile', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                version: 1,
                value: { brand_name: 'AK Bakery' },
            },
        });
        assert.equal(versionOnMissing.res.status, 409);

        const createBrand = await apiJson('/api/v1/website-settings/brand_profile', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                value: {
                    brand_name: 'Adis Kirani Bakery',
                    tagline: 'Fresh Baked Everyday',
                    hero_image_url: 'https://cdn.example.com/hero.webp',
                },
            },
        });
        assert.equal(createBrand.res.status, 201);
        createdWebsiteSettingKeys.push('brand_profile');
        assert.equal(createBrand.json.data.setting.version, 1);
        assert.ok(typeof createBrand.json.data.setting.updated_by_name === 'string' && createBrand.json.data.setting.updated_by_name.length > 0);

        const noopBrand = await apiJson('/api/v1/website-settings/brand_profile', {
            method: 'PUT',
            cookie: ownerCookie,
            body: {
                version: 1,
                value: {
                    brand_name: 'Adis Kirani Bakery',
                    tagline: 'Fresh Baked Everyday',
                    hero_image_url: 'https://cdn.example.com/hero.webp',
                },
            },
        });
        assert.equal(noopBrand.res.status, 400);

        const updateBrand = await apiJson('/api/v1/website-settings/brand_profile', {
            method: 'PUT',
            cookie: ownerCookie,
            body: {
                version: 1,
                value: {
                    brand_name: 'Adis Kirani Bakery & Cake',
                    tagline: 'Fresh Baked Everyday',
                    hero_image_url: 'https://cdn.example.com/hero.webp',
                },
            },
        });
        assert.equal(updateBrand.res.status, 200);
        assert.equal(updateBrand.json.data.setting.version, 2);
        assert.ok(typeof updateBrand.json.data.setting.updated_by_name === 'string' && updateBrand.json.data.setting.updated_by_name.length > 0);

        const staleBrand = await apiJson('/api/v1/website-settings/brand_profile', {
            method: 'PUT',
            cookie: adminCookie,
            body: {
                version: 1,
                value: { brand_name: 'Old Version' },
            },
        });
        assert.equal(staleBrand.res.status, 409);
        assert.equal(staleBrand.json.code, 'STALE_VERSION');

        const pubBrand = await apiJson('/api/v1/public/website-settings/brand_profile');
        assert.equal(pubBrand.res.status, 200);
        assert.equal(pubBrand.json.data.setting.value.brand_name, 'Adis Kirani Bakery & Cake');
        assert.equal(pubBrand.json.data.setting.version, undefined);
        assert.equal(pubBrand.json.data.setting.updated_by, undefined);

        const pubMissingKey = await apiJson('/api/v1/public/website-settings/social_links');
        assert.equal(pubMissingKey.res.status, 404);

        const pubUnknownKey = await apiJson('/api/v1/public/website-settings/internal_key');
        assert.equal(pubUnknownKey.res.status, 400);

        const { rows: wsAuditRows } = await pool.query(
            `SELECT action FROM public.audit_logs
             WHERE entity_type = 'WEBSITE_SETTING' AND entity_id = $1
             ORDER BY created_at ASC`,
            [deriveWebsiteSettingAuditEntityId('brand_profile')]
        );
        assert.deepEqual(
            wsAuditRows.map((r) => r.action),
            ['WEBSITE_SETTING_CREATED', 'WEBSITE_SETTING_UPDATED']
        );

        // Range Mutation Guard: shrink activePeriod starts_at past qrFeedback.submitted_at -> 409
        const { rows: [periodRow] } = await pool.query(
            `SELECT version, starts_at, ends_at FROM public.event_periods WHERE id = $1`,
            [activePeriodId]
        );
        const shrinkPeriod = await apiJson(`/api/v1/event-periods/${activePeriodId}`, {
            method: 'PATCH',
            cookie: ownerCookie,
            body: {
                version: Number(periodRow.version),
                starts_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            },
        });
        assert.equal(shrinkPeriod.res.status, 409);
        assert.match(shrinkPeriod.json.message, /feedback QR event/i);
    });

    it('7. PG Race: POST /public/feedbacks (QR) bersaing dengan POST /feedback-links/:id/revoke (410 tanpa deadlock)', async () => {
        const raceAppName = `ak_race_fb_revoke_${Date.now()}`;
        const racePool = createRacePool(raceAppName);
        const revokeLocked = createDeferred();
        const releaseRevoke = createDeferred();
        let pauseArmed = false;

        const raceDb = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const client = await racePool.connect();
                    let holdOnFeedbackLink = false;
                    return {
                        query: async (sql, params) => {
                            const res = await client.query(sql, params);
                            if (
                                pauseArmed &&
                                !holdOnFeedbackLink &&
                                /FROM public\.feedback_links WHERE id = \$1 FOR UPDATE/i.test(
                                    sql
                                )
                            ) {
                                pauseArmed = false;
                                holdOnFeedbackLink = true;
                                const { rows: [pidRow] } = await client.query(
                                    'SELECT pg_backend_pid() AS pid'
                                );
                                revokeLocked.resolve(pidRow.pid);
                                await releaseRevoke.promise;
                            }
                            return res;
                        },
                        release: (err) => client.release(err),
                    };
                },
            },
        };

        const raceApp = appModule.createApp({ db: raceDb });
        const raceServer = await new Promise((resolve) => {
            const s = raceApp.listen(0, '127.0.0.1', () => resolve(s));
        });
        const raceUrl = `http://127.0.0.1:${raceServer.address().port}`;

        activeRaceCleanupFns.push(async () => {
            releaseRevoke.resolve();
            try {
                await closeServer(raceServer);
            } catch {}
            try {
                await waitWithTimeout(racePool.end(), 5000, 'tutup racePool revoke');
            } catch {}
            await confirmTerminateRaceBackends(raceAppName);
        });

        pauseArmed = true;
        const revokePromise = fetch(`${raceUrl}/api/v1/feedback-links/${activeLinkId}/revoke`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                Cookie: ownerCookie,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ reason: 'Race revoke test' }),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));

        const blockerPid = await waitWithTimeout(revokeLocked.promise, 4000, 'blockerPid revoke');

        const submitPromise = fetch(`${raceUrl}/api/v1/public/feedbacks`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                public_code: activePublicCode,
                customer_name: 'Race Customer',
                rating: 5,
                review: 'Dikirim saat link sedang direvoke',
            }),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));

        await waitForBlockedBackend(raceAppName, blockerPid);
        releaseRevoke.resolve();

        const [revokeRes, submitRes] = await Promise.all([revokePromise, submitPromise]);
        assert.equal(revokeRes.status, 200);
        assert.equal(submitRes.status, 410);
    });

    it('8. PG Race deterministik: moderation, 23505 website_settings/feedback_links, & submit QR vs shrink period', async () => {
        const raceAppName = `ak_race_fb_cms_${Date.now()}`;
        const racePool = createRacePool(raceAppName);

        const modLocked = createDeferred();
        const modRelease = createDeferred();
        let armModPause = true;

        let waBarrierCount = 0;
        const waBarrierReady = createDeferred();
        const waRelease = createDeferred();
        let armWaBarrier = false;

        const settingUpdateLocked = createDeferred();
        const settingUpdateRelease = createDeferred();
        let armSettingUpdatePause = false;

        let linkBarrierCount = 0;
        const linkBarrierReady = createDeferred();
        const linkRelease = createDeferred();
        let armLinkBarrier = false;

        const submitPeriodLocked = createDeferred();
        const submitPeriodRelease = createDeferred();
        let armSubmitPeriodPause = false;

        const raceDb = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const client = await racePool.connect();
                    let pausedModHere = false;
                    let pausedSettingHere = false;
                    let pausedSubmitHere = false;
                    return {
                        query: async (sql, params) => {
                            const res = await client.query(sql, params);
                            if (
                                armModPause &&
                                !pausedModHere &&
                                /FROM public\.feedbacks WHERE id = \$1 FOR UPDATE/i.test(
                                    sql
                                )
                            ) {
                                armModPause = false;
                                pausedModHere = true;
                                const { rows: [pidRow] } = await client.query(
                                    'SELECT pg_backend_pid() AS pid'
                                );
                                modLocked.resolve(pidRow.pid);
                                await modRelease.promise;
                            }
                            if (
                                armWaBarrier &&
                                /FROM public\.website_settings ws\s+WHERE ws\.key = \$1\s+FOR UPDATE/i.test(
                                    sql
                                ) &&
                                res.rows.length === 0
                            ) {
                                waBarrierCount += 1;
                                if (waBarrierCount === 2) {
                                    armWaBarrier = false;
                                    waBarrierReady.resolve();
                                }
                                await waRelease.promise;
                            }
                            if (
                                armSettingUpdatePause &&
                                !pausedSettingHere &&
                                /FROM public\.website_settings ws\s+WHERE ws\.key = \$1\s+FOR UPDATE/i.test(
                                    sql
                                )
                            ) {
                                armSettingUpdatePause = false;
                                pausedSettingHere = true;
                                const { rows: [pidRow] } = await client.query(
                                    'SELECT pg_backend_pid() AS pid'
                                );
                                settingUpdateLocked.resolve(pidRow.pid);
                                await settingUpdateRelease.promise;
                            }
                            if (
                                armLinkBarrier &&
                                /SELECT id FROM public\.feedback_links WHERE period_id = \$1 FOR UPDATE/i.test(
                                    sql
                                ) &&
                                res.rows.length === 0
                            ) {
                                linkBarrierCount += 1;
                                if (linkBarrierCount === 2) {
                                    armLinkBarrier = false;
                                    linkBarrierReady.resolve();
                                }
                                await linkRelease.promise;
                            }
                            if (
                                armSubmitPeriodPause &&
                                !pausedSubmitHere &&
                                /SELECT id, location, starts_at, ends_at\s+FROM public\.event_periods\s+WHERE id = \$1\s+FOR SHARE/i.test(
                                    sql
                                )
                            ) {
                                armSubmitPeriodPause = false;
                                pausedSubmitHere = true;
                                const { rows: [pidRow] } = await client.query(
                                    'SELECT pg_backend_pid() AS pid'
                                );
                                submitPeriodLocked.resolve(pidRow.pid);
                                await submitPeriodRelease.promise;
                            }
                            return res;
                        },
                        release: (err) => client.release(err),
                    };
                },
            },
        };

        const raceApp = appModule.createApp({ db: raceDb });
        const raceServer = await new Promise((resolve) => {
            const s = raceApp.listen(0, '127.0.0.1', () => resolve(s));
        });
        const raceUrl = `http://127.0.0.1:${raceServer.address().port}`;

        activeRaceCleanupFns.push(async () => {
            modRelease.resolve();
            waRelease.resolve();
            settingUpdateRelease.resolve();
            linkRelease.resolve();
            submitPeriodRelease.resolve();
            try {
                await closeServer(raceServer);
            } catch {}
            try {
                await waitWithTimeout(racePool.end(), 5000, 'tutup racePool cms');
            } catch {}
            await confirmTerminateRaceBackends(raceAppName);
        });

        // A. Concurrent moderation on qrFeedbackId (currently version=2, PUBLISHED)
        const modReq1 = fetch(`${raceUrl}/api/v1/feedbacks/${qrFeedbackId}/moderation`, {
            method: 'PATCH',
            headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ version: 2, publication_status: 'HIDDEN' }),
            signal: AbortSignal.timeout(10000),
        }).then((r) => r.status);

        const modBlockerPid = await waitWithTimeout(modLocked.promise, 4000, 'modBlockerPid');

        const modReq2 = fetch(`${raceUrl}/api/v1/feedbacks/${qrFeedbackId}/moderation`, {
            method: 'PATCH',
            headers: { Origin: ORIGIN, Cookie: adminCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ version: 2, publication_status: 'HIDDEN' }),
            signal: AbortSignal.timeout(10000),
        }).then((r) => r.status);

        await waitForBlockedBackend(raceAppName, modBlockerPid);
        modRelease.resolve();

        const modStatuses = (await Promise.all([modReq1, modReq2])).sort((a, b) => a - b);
        assert.deepEqual(modStatuses, [200, 409]);

        // B. Deterministik 23505 race: concurrent initial PUT /website-settings/whatsapp_order dengan barrier 2 worker
        createdWebsiteSettingKeys.push('whatsapp_order');
        armWaBarrier = true;
        const waCreatePayload = {
            value: {
                whatsapp_number: '6281234567890',
                default_message_template: 'Halo AK Bakery',
                is_enabled: true,
            },
        };
        const waReq1 = fetch(`${raceUrl}/api/v1/website-settings/whatsapp_order`, {
            method: 'PUT',
            headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify(waCreatePayload),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));
        const waReq2 = fetch(`${raceUrl}/api/v1/website-settings/whatsapp_order`, {
            method: 'PUT',
            headers: { Origin: ORIGIN, Cookie: adminCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify(waCreatePayload),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));

        await waitWithTimeout(waBarrierReady.promise, 4000, 'waBarrierReady');
        waRelease.resolve();

        const waResults = (await Promise.all([waReq1, waReq2])).sort((a, b) => a.status - b.status);
        assert.deepEqual(
            waResults.map((r) => r.status),
            [201, 409]
        );
        assert.match(waResults[1].json.message, /sudah dibuat oleh permintaan lain/i);

        // C. Concurrent PUT update same version on brand_profile (currently version=2)
        armSettingUpdatePause = true;
        const wsReq1 = fetch(`${raceUrl}/api/v1/website-settings/brand_profile`, {
            method: 'PUT',
            headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                version: 2,
                value: { brand_name: 'AK Bakery Race Winner 1' },
            }),
            signal: AbortSignal.timeout(10000),
        }).then((r) => r.status);

        const wsBlockerPid = await waitWithTimeout(
            settingUpdateLocked.promise,
            4000,
            'wsBlockerPid'
        );

        const wsReq2 = fetch(`${raceUrl}/api/v1/website-settings/brand_profile`, {
            method: 'PUT',
            headers: { Origin: ORIGIN, Cookie: adminCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                version: 2,
                value: { brand_name: 'AK Bakery Race Winner 2' },
            }),
            signal: AbortSignal.timeout(10000),
        }).then((r) => r.status);

        await waitForBlockedBackend(raceAppName, wsBlockerPid);
        settingUpdateRelease.resolve();

        const wsUpdateStatuses = (await Promise.all([wsReq1, wsReq2])).sort((a, b) => a - b);
        assert.deepEqual(wsUpdateStatuses, [200, 409]);

        // D. Deterministik 23505 race: concurrent POST /api/v1/feedback-links pada period_id sama
        const racePeriodId = randomUUID();
        createdPeriodIds.push(racePeriodId);
        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, now() - interval '2 hours', now() + interval '1 day', 'Booth Race PG')`,
            [racePeriodId, eventId]
        );

        armLinkBarrier = true;
        const linkReq1 = fetch(`${raceUrl}/api/v1/feedback-links`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ period_id: racePeriodId }),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));
        const linkReq2 = fetch(`${raceUrl}/api/v1/feedback-links`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ period_id: racePeriodId }),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));

        await waitWithTimeout(linkBarrierReady.promise, 4000, 'linkBarrierReady');
        linkRelease.resolve();

        const linkResults = (await Promise.all([linkReq1, linkReq2])).sort(
            (a, b) => a.status - b.status
        );
        assert.deepEqual(
            linkResults.map((r) => r.status),
            [201, 409]
        );
        const winnerLink = linkResults[0].json.data.feedback_link;
        createdFeedbackLinkIds.push(winnerLink.id);
        assert.match(linkResults[1].json.message, /sudah memiliki tautan feedback QR/i);

        // E. PG Race (pg_blocking_pids): POST /public/feedbacks (QR) vs PATCH /event-periods/:id shrink range
        armSubmitPeriodPause = true;
        const submitRacePromise = fetch(`${raceUrl}/api/v1/public/feedbacks`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                public_code: winnerLink.public_code,
                customer_name: 'Race Range Guard',
                rating: 5,
                review: 'Masuk tepat sebelum periode dipersempit',
            }),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));

        const submitBlockerPid = await waitWithTimeout(
            submitPeriodLocked.promise,
            4000,
            'submitBlockerPid'
        );

        const shrinkRacePromise = fetch(`${raceUrl}/api/v1/event-periods/${racePeriodId}`, {
            method: 'PATCH',
            headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                version: 1,
                starts_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            }),
            signal: AbortSignal.timeout(10000),
        }).then(async (r) => ({ status: r.status, json: await r.json() }));

        await waitForBlockedBackend(raceAppName, submitBlockerPid);
        submitPeriodRelease.resolve();

        const [submitRaceRes, shrinkRaceRes] = await Promise.all([
            submitRacePromise,
            shrinkRacePromise,
        ]);
        assert.equal(submitRaceRes.status, 201);
        createdFeedbackIds.push(submitRaceRes.json.data.feedback.id);
        assert.equal(shrinkRaceRes.status, 409);
        assert.match(shrinkRaceRes.json.message, /feedback QR event/i);
    });
});
