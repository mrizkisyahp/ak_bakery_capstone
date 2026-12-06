const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { createSalesChannelService } = require('../../src/services/salesChannel.service');
const { createConsignmentService } = require('../../src/services/consignment.service');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_chan_${Date.now()}`;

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

describe('Integration: Slice 9 (Sales Channels, Consignment Partners & Branches)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;
    const createdUserIds = new Set();
    const createdChannelIds = new Set();
    const createdPartnerIds = new Set();
    const createdBranchIds = new Set();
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
                'Jl. Melati No. 1',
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

    async function cleanupFixtures(userIds, channelIds, partnerIds, branchIds) {
        if (branchIds.length > 0 || partnerIds.length > 0) {
            await pool.query(
                `DELETE FROM public.consignment_branches
                 WHERE id = ANY($1::uuid[])
                    OR partner_id = ANY($2::uuid[])`,
                [branchIds, partnerIds]
            );
        }

        if (partnerIds.length > 0) {
            await pool.query(
                'DELETE FROM public.consignment_partners WHERE id = ANY($1::uuid[])',
                [partnerIds]
            );
        }

        if (channelIds.length > 0) {
            await pool.query(
                'DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])',
                [channelIds]
            );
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
        dummyHash = await hashPassword('ChannelTest123!');
    });

    afterEach(async () => {
        const userIds = [...createdUserIds].filter((id) => !unconfirmedRaceUsers.has(id));
        const channelIds = [...createdChannelIds];
        const partnerIds = [...createdPartnerIds];
        const branchIds = [...createdBranchIds];

        await cleanupFixtures(userIds, channelIds, partnerIds, branchIds);

        for (const id of userIds) createdUserIds.delete(id);
        for (const id of channelIds) createdChannelIds.delete(id);
        for (const id of partnerIds) createdPartnerIds.delete(id);
        for (const id of branchIds) createdBranchIds.delete(id);
    });

    after(async () => {
        if (unconfirmedRaceUsers.size > 0) {
            const firstErr = [...unconfirmedRaceUsers.values()][0];
            await closeServerFn?.();
            throw firstErr;
        }
        await closeServerFn?.();
    });

    it('RBAC D2, no-store, CSRF Origin, dan ketiadaan DELETE pada sales-channels, consignment-partners, & consignment-branches', async () => {
        const owner = await createTestUser({ suffix: 'rbac_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'rbac_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'rbac_spg', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        const fakeId = randomUUID();
        const prefixes = [
            '/api/v1/sales-channels',
            '/api/v1/consignment-partners',
            '/api/v1/consignment-branches',
        ];

        for (const prefix of prefixes) {
            const unauthRes = await fetch(`${baseUrl}${prefix}`);
            assert.equal(unauthRes.status, 401);
            assert.equal(unauthRes.headers.get('cache-control'), 'no-store');

            const csrfRes = await fetch(`${baseUrl}${prefix}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: 'https://evil.example',
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({}),
            });
            assert.equal(csrfRes.status, 403);

            for (const session of [adminSession, spgSession]) {
                const listRes = await fetch(`${baseUrl}${prefix}`, {
                    headers: { Cookie: session.cookieHeader },
                });
                assert.equal(listRes.status, 403);
                assert.equal(listRes.headers.get('cache-control'), 'no-store');

                const detailRes = await fetch(`${baseUrl}${prefix}/${fakeId}`, {
                    headers: { Cookie: session.cookieHeader },
                });
                assert.equal(detailRes.status, 403);

                const createRes = await fetch(`${baseUrl}${prefix}`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: session.cookieHeader,
                    },
                    body: JSON.stringify({ name: 'Test' }),
                });
                assert.equal(createRes.status, 403);

                const patchRes = await fetch(`${baseUrl}${prefix}/${fakeId}`, {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: session.cookieHeader,
                    },
                    body: JSON.stringify({ name: 'Test', version: 1 }),
                });
                assert.equal(patchRes.status, 403);
            }

            const deleteRes = await fetch(`${baseUrl}${prefix}/${fakeId}`, {
                method: 'DELETE',
                headers: {
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
            });
            assert.equal(deleteRes.status, 404);
        }
    });

    it('CRUD sales_channels: duplikat case-insensitive 409, filter/search/pagination, version conflict 409, audit, & rollback atomik', async () => {
        const owner = await createTestUser({ suffix: 'ch_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const createRes = await fetch(`${baseUrl}/api/v1/sales-channels`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `  ${TEST_PREFIX} Booth Bazaar  `,
                channel_kind: 'EVENT',
            }),
        });
        assert.equal(createRes.status, 201);
        const createBody = await createRes.json();
        const ch = createBody.data.sales_channel;
        createdChannelIds.add(ch.id);
        assert.equal(ch.name, `${TEST_PREFIX} Booth Bazaar`);
        assert.equal(ch.channel_kind, 'EVENT');
        assert.equal(ch.is_active, true);
        assert.equal(ch.version, 1);

        // Duplikat case-insensitive -> 409
        const dupRes = await fetch(`${baseUrl}/api/v1/sales-channels`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} booth bazaar`,
                channel_kind: 'ONLINE',
            }),
        });
        assert.equal(dupRes.status, 409);

        // Ubah channel_kind saat belum dipakai di keuangan -> 200
        const chgKindRes = await fetch(`${baseUrl}/api/v1/sales-channels/${ch.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                channel_kind: 'ONLINE',
                version: 1,
            }),
        });
        assert.equal(chgKindRes.status, 200);
        const chgKindBody = await chgKindRes.json();
        assert.equal(chgKindBody.data.sales_channel.channel_kind, 'ONLINE');
        assert.equal(chgKindBody.data.sales_channel.version, 2);

        // Stale version -> 409
        const staleRes = await fetch(`${baseUrl}/api/v1/sales-channels/${ch.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Gagal`,
                version: 1,
            }),
        });
        assert.equal(staleRes.status, 409);

        // Nonaktifkan (deactivate) + buat kanal kedua untuk cek filter/search
        const deactRes = await fetch(`${baseUrl}/api/v1/sales-channels/${ch.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                is_active: false,
                version: 2,
            }),
        });
        assert.equal(deactRes.status, 200);

        const ch2Res = await fetch(`${baseUrl}/api/v1/sales-channels`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Toko Langsung`,
                channel_kind: 'DIRECT',
            }),
        });
        assert.equal(ch2Res.status, 201);
        const ch2 = (await ch2Res.json()).data.sales_channel;
        createdChannelIds.add(ch2.id);

        const listRes = await fetch(
            `${baseUrl}/api/v1/sales-channels?channel_kind=ONLINE&is_active=false&search=${encodeURIComponent(TEST_PREFIX)}`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(listRes.status, 200);
        const listBody = await listRes.json();
        assert.equal(listBody.data.sales_channels.length, 1);
        assert.equal(listBody.data.sales_channels[0].id, ch.id);

        const detailRes = await fetch(`${baseUrl}/api/v1/sales-channels/${ch.id}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(detailRes.status, 200);
        assert.equal((await detailRes.json()).data.sales_channel.version, 3);

        // Audit log tercatat
        const { rows: auditRows } = await pool.query(
            `SELECT action FROM public.audit_logs
             WHERE entity_type = 'SALES_CHANNEL' AND entity_id = $1
             ORDER BY created_at ASC`,
            [ch.id]
        );
        assert.deepEqual(
            auditRows.map((r) => r.action),
            ['SALES_CHANNEL_CREATED', 'SALES_CHANNEL_UPDATED', 'SALES_CHANNEL_UPDATED']
        );

        // Rollback atomik saat recordAuditLog gagal
        const failingService = createSalesChannelService({
            db: { query: (t, p) => pool.query(t, p), pool },
            auditService: {
                recordAuditLog: async () => {
                    throw new Error('Simulasi gagal audit sales channel');
                },
            },
        });
        await assert.rejects(
            () =>
                failingService.createSalesChannel({
                    actorId: owner.id,
                    actorSessionId: ownerSession.sessionId,
                    data: { name: `${TEST_PREFIX} Rollback Kanal`, channel_kind: 'EVENT' },
                }),
            /Simulasi gagal audit sales channel/
        );
        const { rows: rbRows } = await pool.query(
            'SELECT id FROM public.sales_channels WHERE name = $1',
            [`${TEST_PREFIX} Rollback Kanal`]
        );
        assert.equal(rbRows.length, 0);
    });

    it('Safeguard HTTP sales_channels: tolak ubah channel_kind (409) saat direferensikan di keuangan namun izinkan ubah nama/is_active', async () => {
        const owner = await createTestUser({ suffix: 'ch_guard_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const customApp = app.createApp({
            checkChannelReferencedInFinance: async () => true,
        });
        await customApp.init();
        const started = await startTestServer(customApp);

        try {
            const createRes = await fetch(`${started.baseUrl}/api/v1/sales-channels`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    name: `${TEST_PREFIX} Kanal Keuangan`,
                    channel_kind: 'CONSIGNMENT',
                }),
            });
            assert.equal(createRes.status, 201);
            const ch = (await createRes.json()).data.sales_channel;
            createdChannelIds.add(ch.id);

            const blockedRes = await fetch(`${started.baseUrl}/api/v1/sales-channels/${ch.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    channel_kind: 'ONLINE',
                    version: 1,
                }),
            });
            assert.equal(blockedRes.status, 409);

            // Rename, deactivate, & kirim channel_kind identik tetap diizinkan (200)
            const allowedRes = await fetch(`${started.baseUrl}/api/v1/sales-channels/${ch.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    name: `${TEST_PREFIX} Kanal Keuangan Rename`,
                    channel_kind: 'CONSIGNMENT',
                    is_active: false,
                    version: 1,
                }),
            });
            assert.equal(allowedRes.status, 200);
            const updated = (await allowedRes.json()).data.sales_channel;
            assert.equal(updated.name, `${TEST_PREFIX} Kanal Keuangan Rename`);
            assert.equal(updated.channel_kind, 'CONSIGNMENT');
            assert.equal(updated.is_active, false);
            assert.equal(updated.version, 2);
        } finally {
            await started.close();
        }
    });

    it('CRUD consignment_partners & consignment_branches: composite unique, partner nonaktif guard, clear address, safeguard reparent, & rollback atomik', async () => {
        const owner = await createTestUser({ suffix: 'cons_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        // Buat 2 mitra
        const p1Res = await fetch(`${baseUrl}/api/v1/consignment-partners`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Mitra Alpha` }),
        });
        assert.equal(p1Res.status, 201);
        const p1 = (await p1Res.json()).data.partner;
        createdPartnerIds.add(p1.id);

        // Duplikat nama mitra case-insensitive -> 409
        const pDupRes = await fetch(`${baseUrl}/api/v1/consignment-partners`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} mitra alpha` }),
        });
        assert.equal(pDupRes.status, 409);

        const p2Res = await fetch(`${baseUrl}/api/v1/consignment-partners`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Mitra Beta` }),
        });
        assert.equal(p2Res.status, 201);
        const p2 = (await p2Res.json()).data.partner;
        createdPartnerIds.add(p2.id);

        // Buat cabang di Mitra Alpha
        const b1Res = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p1.id,
                name: `${TEST_PREFIX} Cabang Depok`,
                address: 'Jl. Margonda Raya No. 10',
            }),
        });
        assert.equal(b1Res.status, 201);
        const b1 = (await b1Res.json()).data.branch;
        createdBranchIds.add(b1.id);
        assert.equal(b1.partner_id, p1.id);
        assert.equal(b1.partner_name, p1.name);
        assert.equal(b1.address, 'Jl. Margonda Raya No. 10');

        // Duplikat (partner_id, lower(name)) pada mitra sama -> 409
        const bDupSameRes = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p1.id,
                name: `${TEST_PREFIX} cabang depok`,
            }),
        });
        assert.equal(bDupSameRes.status, 409);

        // Nama cabang sama pada mitra berbeda -> 201
        const b2Res = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p2.id,
                name: `${TEST_PREFIX} cabang depok`,
            }),
        });
        assert.equal(b2Res.status, 201);
        const b2 = (await b2Res.json()).data.branch;
        createdBranchIds.add(b2.id);
        assert.equal(b2.address, null);

        // Reparent saat belum dipakai di keuangan -> 200 (pindah b1 dari p1 ke p2 dengan nama unik)
        const preRenameB1 = await fetch(`${baseUrl}/api/v1/consignment-branches/${b1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p2.id,
                name: `${TEST_PREFIX} Cabang Margonda`,
                version: 1,
            }),
        });
        assert.equal(preRenameB1.status, 200);
        const movedB1 = (await preRenameB1.json()).data.branch;
        assert.equal(movedB1.partner_id, p2.id);
        assert.equal(movedB1.version, 2);

        // Pindah kembali ke p1 & clear address ke null
        const backRes = await fetch(`${baseUrl}/api/v1/consignment-branches/${b1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p1.id,
                address: null,
                version: 2,
            }),
        });
        assert.equal(backRes.status, 200);
        const backB1 = (await backRes.json()).data.branch;
        assert.equal(backB1.address, null);
        assert.equal(backB1.version, 3);

        // Nonaktifkan Mitra Alpha -> create branch atau reparent ke p1 harus 400
        const deactP1Res = await fetch(`${baseUrl}/api/v1/consignment-partners/${p1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ is_active: false, version: 1 }),
        });
        assert.equal(deactP1Res.status, 200);

        const failCreateBranch = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ partner_id: p1.id, name: `${TEST_PREFIX} Cabang Baru` }),
        });
        assert.equal(failCreateBranch.status, 400);

        const failReparentToInactive = await fetch(
            `${baseUrl}/api/v1/consignment-branches/${b2.id}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ partner_id: p1.id, version: 1 }),
            }
        );
        assert.equal(failReparentToInactive.status, 400);

        // Cabang b1 (milik p1 yang kini nonaktif) tetap bisa di-rename dan di-nonaktifkan (200)
        const deactB1Res = await fetch(`${baseUrl}/api/v1/consignment-branches/${b1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Cabang Margonda Tutup`,
                is_active: false,
                version: 3,
            }),
        });
        assert.equal(deactB1Res.status, 200);

        // Reaktivasi cabang b1 saat p1 nonaktif -> 400
        const reactivateB1Res = await fetch(`${baseUrl}/api/v1/consignment-branches/${b1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                is_active: true,
                version: 4,
            }),
        });
        assert.equal(reactivateB1Res.status, 400);

        // Filter list branches by partner_id & search
        const listBranchRes = await fetch(
            `${baseUrl}/api/v1/consignment-branches?partner_id=${p1.id}&is_active=false&search=${encodeURIComponent('Tutup')}`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(listBranchRes.status, 200);
        const listBranchBody = await listBranchRes.json();
        assert.equal(listBranchBody.data.branches.length, 1);
        assert.equal(listBranchBody.data.branches[0].id, b1.id);

        // Pastikan audit CONSIGNMENT_BRANCH menyimpan field address (tidak terhapus sanitizer USER)
        const { rows: branchAuditRows } = await pool.query(
            `SELECT action, after_data
             FROM public.audit_logs
             WHERE entity_type = 'CONSIGNMENT_BRANCH' AND entity_id = $1
             ORDER BY created_at ASC`,
            [b1.id]
        );
        assert.equal(branchAuditRows[0].action, 'CONSIGNMENT_BRANCH_CREATED');
        assert.equal(branchAuditRows[0].after_data.address, 'Jl. Margonda Raya No. 10');

        // Safeguard HTTP branch: tolak reparent partner_id (409) saat direferensikan di keuangan
        const customApp = app.createApp({
            checkBranchReferencedInFinance: async () => true,
        });
        await customApp.init();
        const started = await startTestServer(customApp);
        try {
            const blockedReparent = await fetch(
                `${started.baseUrl}/api/v1/consignment-branches/${b2.id}`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ partner_id: p1.id, version: 1 }),
                }
            );
            assert.equal(blockedReparent.status, 409);

            // Rename & address update saat direferensikan tetap 200
            const allowedBranchUpdate = await fetch(
                `${started.baseUrl}/api/v1/consignment-branches/${b2.id}`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        partner_id: p2.id,
                        name: `${TEST_PREFIX} Cabang Beta Resmi`,
                        address: 'Jl. Juanda No. 5',
                        version: 1,
                    }),
                }
            );
            assert.equal(allowedBranchUpdate.status, 200);
        } finally {
            await started.close();
        }

        // Rollback atomik saat audit gagal pada createBranch
        const failingService = createConsignmentService({
            db: { query: (t, p) => pool.query(t, p), pool },
            auditService: {
                recordAuditLog: async () => {
                    throw new Error('Simulasi gagal audit cabang');
                },
            },
        });
        await assert.rejects(
            () =>
                failingService.createBranch({
                    actorId: owner.id,
                    actorSessionId: ownerSession.sessionId,
                    data: { partner_id: p2.id, name: `${TEST_PREFIX} Rollback Cabang` },
                }),
            /Simulasi gagal audit cabang/
        );
        const { rows: rbBranch } = await pool.query(
            'SELECT id FROM public.consignment_branches WHERE name = $1',
            [`${TEST_PREFIX} Rollback Cabang`]
        );
        assert.equal(rbBranch.length, 0);
    });

    it('Concurrency race PATCH sales_channels & consignment_branches: 1x 200 dan 1x 409', async () => {
        const owner = await createTestUser({ suffix: 'race_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const chId = randomUUID();
        await pool.query(
            `INSERT INTO public.sales_channels (id, name, channel_kind)
             VALUES ($1, $2, 'DIRECT')`,
            [chId, `${TEST_PREFIX} Race Channel`]
        );
        createdChannelIds.add(chId);

        const partnerId = randomUUID();
        await pool.query(
            `INSERT INTO public.consignment_partners (id, name)
             VALUES ($1, $2)`,
            [partnerId, `${TEST_PREFIX} Race Partner`]
        );
        createdPartnerIds.add(partnerId);

        const branchId = randomUUID();
        await pool.query(
            `INSERT INTO public.consignment_branches (id, partner_id, name, address)
             VALUES ($1, $2, $3, 'Jl. Race 1')`,
            [branchId, partnerId, `${TEST_PREFIX} Race Branch`]
        );
        createdBranchIds.add(branchId);

        async function runRace({ targetTable, path, body1, body2 }) {
            const raceAppName = `ak_bakery_slice9_race_${Date.now()}_${randomUUID().slice(0, 6)}`;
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
                                    sql.includes(`FROM ${targetTable}`) &&
                                    sql.includes('FOR UPDATE')
                                ) {
                                    holdLockUsed = true;
                                    heldFirstLock = true;
                                    firstLocked.resolve();
                                    await waitWithTimeout(
                                        releaseFirst.promise,
                                        4000,
                                        `releaseFirst ${targetTable}`
                                    );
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
                unconfirmedRaceUsers.set(owner.id, new Error(`Race ${targetTable} belum selesai`));

                const req1 = fetch(`${raceBaseUrl}${path}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify(body1),
                });
                requests.push(req1);

                await waitWithTimeout(firstLocked.promise, 4000, `req1 lock ${targetTable}`);

                const req2 = fetch(`${raceBaseUrl}${path}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify(body2),
                });
                requests.push(req2);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                const [res1, res2] = await Promise.all([req1, req2]);
                const statuses = [res1.status, res2.status].sort();
                assert.deepEqual(statuses, [200, 409]);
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
                    await waitWithTimeout(
                        endPromise,
                        3000,
                        'racePool.end() setelah terminasi'
                    );
                    dbConfirmed = true;
                } finally {
                    if (dbConfirmed) {
                        unconfirmedRaceUsers.delete(owner.id);
                    }
                }
            }
        }

        await runRace({
            targetTable: 'public.sales_channels',
            path: `/api/v1/sales-channels/${chId}`,
            body1: { name: `${TEST_PREFIX} Race Channel A`, version: 1 },
            body2: { name: `${TEST_PREFIX} Race Channel B`, version: 1 },
        });

        await runRace({
            targetTable: 'public.consignment_branches',
            path: `/api/v1/consignment-branches/${branchId}`,
            body1: { name: `${TEST_PREFIX} Race Branch A`, version: 1 },
            body2: { name: `${TEST_PREFIX} Race Branch B`, version: 1 },
        });
    });

    it('consignment_branches city & branch_code: simpan/audit, partial unique index (partner_id, lower(branch_code)), filter search, dan clear ke null', async () => {
        const owner = await createTestUser({ suffix: 'city_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const p1Res = await fetch(`${baseUrl}/api/v1/consignment-partners`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Partner City 1` }),
        });
        assert.equal(p1Res.status, 201);
        const p1 = (await p1Res.json()).data.partner;
        createdPartnerIds.add(p1.id);

        const p2Res = await fetch(`${baseUrl}/api/v1/consignment-partners`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Partner City 2` }),
        });
        assert.equal(p2Res.status, 201);
        const p2 = (await p2Res.json()).data.partner;
        createdPartnerIds.add(p2.id);

        const b1Res = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p1.id,
                name: `${TEST_PREFIX} Transmart Depok`,
                address: 'Jl. Dewi Sartika',
                city: '  Depok  ',
                branch_code: '  TM-DPK-01  ',
            }),
        });
        assert.equal(b1Res.status, 201);
        const b1 = (await b1Res.json()).data.branch;
        createdBranchIds.add(b1.id);
        assert.equal(b1.city, 'Depok');
        assert.equal(b1.branch_code, 'TM-DPK-01');

        // Audit snapshot menyimpan city & branch_code
        const { rows: auditRows } = await pool.query(
            `SELECT after_data
             FROM public.audit_logs
             WHERE entity_type = 'CONSIGNMENT_BRANCH' AND entity_id = $1
             ORDER BY created_at ASC`,
            [b1.id]
        );
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0].after_data.city, 'Depok');
        assert.equal(auditRows[0].after_data.branch_code, 'TM-DPK-01');

        // Duplikat branch_code case-insensitive pada mitra sama -> 409
        const dupCodeSamePartner = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p1.id,
                name: `${TEST_PREFIX} Transmart Cinere`,
                city: 'Depok',
                branch_code: 'tm-dpk-01',
            }),
        });
        assert.equal(dupCodeSamePartner.status, 409);

        // Kode cabang sama pada mitra berbeda -> 201
        const sameCodeDiffPartner = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p2.id,
                name: `${TEST_PREFIX} Cabang Mitra 2`,
                city: 'Bekasi',
                branch_code: 'tm-dpk-01',
            }),
        });
        assert.equal(sameCodeDiffPartner.status, 201);
        const bDiff = (await sameCodeDiffPartner.json()).data.branch;
        createdBranchIds.add(bDiff.id);

        // Partial unique index: banyak cabang dengan branch_code null pada mitra sama tetap 201
        const nullCode1 = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p1.id,
                name: `${TEST_PREFIX} Cabang Tanpa Kode 1`,
                city: 'Bogor',
                branch_code: null,
            }),
        });
        assert.equal(nullCode1.status, 201);
        createdBranchIds.add((await nullCode1.json()).data.branch.id);

        const nullCode2 = await fetch(`${baseUrl}/api/v1/consignment-branches`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                partner_id: p1.id,
                name: `${TEST_PREFIX} Cabang Tanpa Kode 2`,
                branch_code: '   ',
            }),
        });
        assert.equal(nullCode2.status, 201);
        const bNull2 = (await nullCode2.json()).data.branch;
        createdBranchIds.add(bNull2.id);
        assert.equal(bNull2.city, null);
        assert.equal(bNull2.branch_code, null);

        // Search mencocokkan city & branch_code
        const searchByCity = await fetch(
            `${baseUrl}/api/v1/consignment-branches?partner_id=${p1.id}&search=${encodeURIComponent('Bogor')}`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(searchByCity.status, 200);
        assert.equal((await searchByCity.json()).data.branches.length, 1);

        const searchByCode = await fetch(
            `${baseUrl}/api/v1/consignment-branches?partner_id=${p1.id}&search=${encodeURIComponent('tm-dpk-01')}`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(searchByCode.status, 200);
        const codeMatches = (await searchByCode.json()).data.branches;
        assert.equal(codeMatches.length, 1);
        assert.equal(codeMatches[0].id, b1.id);

        // Update lalu clear city & branch_code kembali ke null
        const patchClear = await fetch(`${baseUrl}/api/v1/consignment-branches/${b1.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                city: '   ',
                branch_code: null,
                version: 1,
            }),
        });
        assert.equal(patchClear.status, 200);
        const cleared = (await patchClear.json()).data.branch;
        assert.equal(cleared.city, null);
        assert.equal(cleared.branch_code, null);
        assert.equal(cleared.version, 2);
    });
});