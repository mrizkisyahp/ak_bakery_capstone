const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { createEventService } = require('../../src/services/event.service');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_evt_${Date.now()}`;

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

describe('Integration: Slice 10 (Events, Event Periods, SPG Assignments & EXCLUDE USING gist)', () => {
    let baseUrl;
    let closeServerFn;
    let dummyHash;
    const createdUserIds = new Set();
    const createdEventIds = new Set();
    const createdPeriodIds = new Set();
    const createdAssignmentIds = new Set();
    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceEvents = new Set();
    const unconfirmedRacePeriods = new Set();
    const unconfirmedRaceAssignments = new Set();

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
                'Jl. Kenanga No. 1',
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

    async function cleanupFixtures(userIds, eventIds, periodIds, assignmentIds) {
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
                 WHERE id = ANY($1::uuid[])
                    OR event_id = ANY($2::uuid[])`,
                [periodIds, eventIds]
            );
        }

        if (eventIds.length > 0) {
            await pool.query('DELETE FROM public.events WHERE id = ANY($1::uuid[])', [eventIds]);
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
        dummyHash = await hashPassword('EventTest123!');
    });

    afterEach(async () => {
        const userIds = [...createdUserIds].filter((id) => !unconfirmedRaceUsers.has(id));
        const eventIds = [...createdEventIds].filter((id) => !unconfirmedRaceEvents.has(id));
        const periodIds = [...createdPeriodIds].filter((id) => !unconfirmedRacePeriods.has(id));
        const assignmentIds = [...createdAssignmentIds].filter(
            (id) => !unconfirmedRaceAssignments.has(id)
        );

        await cleanupFixtures(userIds, eventIds, periodIds, assignmentIds);

        for (const id of userIds) createdUserIds.delete(id);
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

    it('RBAC, no-store, CSRF Origin, & ketiadaan DELETE pada /events, /event-periods, /event-assignments, serta /spg/active-assignment', async () => {
        const owner = await createTestUser({ suffix: 'rbac_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'rbac_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'rbac_spg', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        const fakeId = randomUUID();
        const allPrefixes = ['/api/v1/events', '/api/v1/event-periods', '/api/v1/event-assignments'];

        for (const prefix of allPrefixes) {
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

            // SPG dilarang di seluruh /events, /event-periods, & /event-assignments
            assert.equal(
                (await fetch(`${baseUrl}${prefix}`, { headers: { Cookie: spgSession.cookieHeader } }))
                    .status,
                403
            );
            assert.equal(
                (
                    await fetch(`${baseUrl}${prefix}/${fakeId}`, {
                        headers: { Cookie: spgSession.cookieHeader },
                    })
                ).status,
                403
            );
            assert.equal(
                (
                    await fetch(`${baseUrl}${prefix}`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Origin: ORIGIN,
                            Cookie: spgSession.cookieHeader,
                        },
                        body: JSON.stringify({}),
                    })
                ).status,
                403
            );
            assert.equal(
                (
                    await fetch(`${baseUrl}${prefix}/${fakeId}`, {
                        method: 'PATCH',
                        headers: {
                            'Content-Type': 'application/json',
                            Origin: ORIGIN,
                            Cookie: spgSession.cookieHeader,
                        },
                        body: JSON.stringify({ version: 1 }),
                    })
                ).status,
                403
            );

            assert.equal(
                (
                    await fetch(`${baseUrl}${prefix}/${fakeId}`, {
                        method: 'DELETE',
                        headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
                    })
                ).status,
                404
            );
        }

        // ADMIN dilarang total di /event-assignments serta mutasi master /events POST dan /event-periods POST/PATCH
        for (const [method, path, body] of [
            ['GET', '/api/v1/event-assignments'],
            ['GET', `/api/v1/event-assignments/${fakeId}`],
            ['POST', '/api/v1/event-assignments', {}],
            ['PATCH', `/api/v1/event-assignments/${fakeId}`, { version: 1 }],
            ['POST', `/api/v1/event-assignments/${fakeId}/revoke`, { version: 1 }],
            ['POST', '/api/v1/events', { name: 'Forbidden Admin Create' }],
            ['POST', '/api/v1/event-periods', {}],
            ['PATCH', `/api/v1/event-periods/${fakeId}`, { version: 1 }],
            // Pre-validation 403 saat ADMIN coba ubah master field event (tanpa version sekalipun)
            ['PATCH', `/api/v1/events/${fakeId}`, { name: 'Ubah Nama' }],
            ['PATCH', `/api/v1/events/${fakeId}`, { is_active: false }],
        ]) {
            const adminBlocked = await fetch(`${baseUrl}${path}`, {
                method,
                headers: {
                    ...(body ? { 'Content-Type': 'application/json', Origin: ORIGIN } : {}),
                    Cookie: adminSession.cookieHeader,
                },
                body: body ? JSON.stringify(body) : undefined,
            });
            assert.equal(adminBlocked.status, 403, `ADMIN harus 403 di ${method} ${path}`);
        }

        // Owner create event (default is_published=false) + period -> ADMIN boleh GET & PATCH CMS fields (is_published/description/image_url)
        const ownerCreateEv = await fetch(`${baseUrl}/api/v1/events`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} RBAC CMS Event` }),
        });
        assert.equal(ownerCreateEv.status, 201);
        const createdRbacEv = (await ownerCreateEv.json()).data.event;
        createdEventIds.add(createdRbacEv.id);
        assert.equal(createdRbacEv.is_active, true);
        assert.equal(createdRbacEv.is_published, false);

        const ownerCreatePer = await fetch(`${baseUrl}/api/v1/event-periods`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                event_id: createdRbacEv.id,
                starts_at: '2026-07-01',
                ends_at: '2026-07-02',
                location: 'Booth CMS',
            }),
        });
        assert.equal(ownerCreatePer.status, 201);
        const createdRbacPer = (await ownerCreatePer.json()).data.period;
        createdPeriodIds.add(createdRbacPer.id);
        assert.equal(createdRbacPer.event_is_published, false);

        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/events?is_published=invalid`, {
                    headers: { Cookie: adminSession.cookieHeader },
                })
            ).status,
            400
        );

        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/events?is_published=false`, {
                    headers: { Cookie: adminSession.cookieHeader },
                })
            ).status,
            200
        );
        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/events/${createdRbacEv.id}`, {
                    headers: { Cookie: adminSession.cookieHeader },
                })
            ).status,
            200
        );
        const adminPeriodsRes = await fetch(`${baseUrl}/api/v1/event-periods?event_id=${createdRbacEv.id}`, {
            headers: { Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminPeriodsRes.status, 200);
        const adminPeriodsBody = (await adminPeriodsRes.json()).data;
        assert.equal(adminPeriodsBody.periods[0].event_is_published, false);

        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/event-periods/${createdRbacPer.id}`, {
                    headers: { Cookie: adminSession.cookieHeader },
                })
            ).status,
            200
        );

        const adminPatchCms = await fetch(`${baseUrl}/api/v1/events/${createdRbacEv.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: adminSession.cookieHeader,
            },
            body: JSON.stringify({
                is_published: true,
                description: 'Visibilitas diatur Admin',
                image_url: 'https://cdn.example.com/cms-ev.jpg',
                version: 1,
            }),
        });
        assert.equal(adminPatchCms.status, 200);
        const adminPatchedEv = (await adminPatchCms.json()).data.event;
        assert.equal(adminPatchedEv.is_published, true);
        assert.equal(adminPatchedEv.is_active, true);
        assert.equal(adminPatchedEv.description, 'Visibilitas diatur Admin');
        assert.equal(adminPatchedEv.version, 2);

        const { rows: eventAuditRows } = await pool.query(
            `SELECT before_data, after_data
             FROM public.audit_logs
             WHERE actor_id = $1
               AND entity_type = 'EVENT'
               AND entity_id = $2
               AND action = 'EVENT_UPDATED'
             ORDER BY created_at DESC`,
            [admin.id, createdRbacEv.id]
        );
        assert.equal(eventAuditRows.length, 1);
        assert.equal(eventAuditRows[0].before_data.is_published, false);
        assert.equal(eventAuditRows[0].after_data.is_published, true);

        const ownerPatchPer = await fetch(`${baseUrl}/api/v1/event-periods/${createdRbacPer.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                location: 'Booth CMS Updated',
                version: 1,
            }),
        });
        assert.equal(ownerPatchPer.status, 200);
        const ownerPatchedPerBody = await ownerPatchPer.json();
        assert.equal(ownerPatchedPerBody.data.period.event_is_published, true);
        assert.equal(ownerPatchedPerBody.data.period.location, 'Booth CMS Updated');

        const filterPublishedRes = await fetch(
            `${baseUrl}/api/v1/events?is_published=true&search=${encodeURIComponent(TEST_PREFIX + ' RBAC CMS Event')}`,
            { headers: { Cookie: adminSession.cookieHeader } }
        );
        assert.equal(filterPublishedRes.status, 200);
        assert.equal((await filterPublishedRes.json()).data.events[0].id, createdRbacEv.id);

        // /spg/active-assignment: hanya SPG (SUPERADMIN & ADMIN -> 403, unauth -> 401)
        const unauthSpg = await fetch(`${baseUrl}/api/v1/spg/active-assignment`);
        assert.equal(unauthSpg.status, 401);
        assert.equal(unauthSpg.headers.get('cache-control'), 'no-store');

        for (const nonSpgSession of [ownerSession, adminSession]) {
            const forbiddenRes = await fetch(`${baseUrl}/api/v1/spg/active-assignment`, {
                headers: { Cookie: nonSpgSession.cookieHeader },
            });
            assert.equal(forbiddenRes.status, 403);
        }

        const spgEmptyRes = await fetch(`${baseUrl}/api/v1/spg/active-assignment`, {
            headers: { Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgEmptyRes.status, 200);
        const spgEmptyBody = await spgEmptyRes.json();
        assert.equal(spgEmptyBody.data.has_active_assignment, false);
        assert.equal(spgEmptyBody.data.assignment, null);

        // /spg/assignments: hanya SPG (SUPERADMIN & ADMIN -> 403, unauth -> 401, query invalid -> 400)
        const unauthSpgList = await fetch(`${baseUrl}/api/v1/spg/assignments`);
        assert.equal(unauthSpgList.status, 401);
        assert.equal(unauthSpgList.headers.get('cache-control'), 'no-store');

        for (const nonSpgSession of [ownerSession, adminSession]) {
            const forbiddenRes = await fetch(`${baseUrl}/api/v1/spg/assignments`, {
                headers: { Cookie: nonSpgSession.cookieHeader },
            });
            assert.equal(forbiddenRes.status, 403);
        }

        for (const invalidQuery of ['?user_id=' + spg.id, '?status=invalid']) {
            const badRes = await fetch(`${baseUrl}/api/v1/spg/assignments${invalidQuery}`, {
                headers: { Cookie: spgSession.cookieHeader },
            });
            assert.equal(badRes.status, 400);
        }

        const spgListEmptyRes = await fetch(`${baseUrl}/api/v1/spg/assignments`, {
            headers: { Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgListEmptyRes.status, 200);
        assert.equal(spgListEmptyRes.headers.get('cache-control'), 'no-store');
        const spgListEmptyBody = await spgListEmptyRes.json();
        assert.deepEqual(spgListEmptyBody.data.assignments, []);
        assert.equal(spgListEmptyBody.data.pagination.total, 0);
    });

    it('Live GET /spg/assignments mengembalikan jadwal milik SPG sendiri (ongoing + upcoming default, filter status, sort_order) tanpa mewajibkan shift aktif hari ini', async () => {
        const owner = await createTestUser({ suffix: 'sched_owner', role: 'SUPERADMIN' });
        const spg1 = await createTestUser({ suffix: 'sched_spg1', role: 'SPG' });
        const spg2 = await createTestUser({ suffix: 'sched_spg2', role: 'SPG' });
        const spgUpcomingOnly = await createTestUser({ suffix: 'sched_spg3', role: 'SPG' });

        const spg1Session = await insertActiveSession(spg1.id);
        const spgUpcomingSession = await insertActiveSession(spgUpcomingOnly.id);

        const nowMs = Date.now();
        const insertEventAndPeriod = async ({ suffix, isActive = true, startsAt, endsAt, location }) => {
            const { rows: [ev] } = await pool.query(
                `INSERT INTO public.events (name, description, is_active)
                 VALUES ($1, $2, $3)
                 RETURNING id`,
                [`${TEST_PREFIX}_${suffix}`, 'Jadwal test', isActive]
            );
            createdEventIds.add(ev.id);

            const { rows: [period] } = await pool.query(
                `INSERT INTO public.event_periods (event_id, starts_at, ends_at, location)
                 VALUES ($1, $2, $3, $4)
                 RETURNING id`,
                [ev.id, startsAt, endsAt, location]
            );
            createdPeriodIds.add(period.id);
            return { eventId: ev.id, periodId: period.id };
        };

        const insertAssign = async ({ periodId, userId, startsAt, endsAt, revokedAt = null }) => {
            const { rows: [asg] } = await pool.query(
                `INSERT INTO public.event_assignments (period_id, user_id, starts_at, ends_at, revoked_at, assigned_by)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING id`,
                [periodId, userId, startsAt, endsAt, revokedAt, owner.id]
            );
            createdAssignmentIds.add(asg.id);
            return asg.id;
        };

        // 1. Ongoing active event untuk spg1
        const ongoingEv = await insertEventAndPeriod({
            suffix: 'sched_ongoing',
            startsAt: new Date(nowMs - 3600_000).toISOString(),
            endsAt: new Date(nowMs + 7200_000).toISOString(),
            location: 'Booth Ongoing',
        });
        const ongoingAssignId = await insertAssign({
            periodId: ongoingEv.periodId,
            userId: spg1.id,
            startsAt: new Date(nowMs - 1800_000).toISOString(),
            endsAt: new Date(nowMs + 3600_000).toISOString(),
        });

        // 2. Upcoming active event untuk spg1 (juga dipakai spgUpcomingOnly pada event terpisah)
        const upcomingEv = await insertEventAndPeriod({
            suffix: 'sched_upcoming',
            startsAt: new Date(nowMs + 86400_000).toISOString(),
            endsAt: new Date(nowMs + 3 * 86400_000).toISOString(),
            location: 'Booth Upcoming',
        });
        const upcomingAssignId = await insertAssign({
            periodId: upcomingEv.periodId,
            userId: spg1.id,
            startsAt: new Date(nowMs + 86400_000).toISOString(),
            endsAt: new Date(nowMs + 2 * 86400_000).toISOString(),
        });
        const onlyUpcomingAssignId = await insertAssign({
            periodId: upcomingEv.periodId,
            userId: spgUpcomingOnly.id,
            startsAt: new Date(nowMs + 2 * 86400_000).toISOString(),
            endsAt: new Date(nowMs + 3 * 86400_000).toISOString(),
        });

        // 3. Completed assignment untuk spg1
        const completedEv = await insertEventAndPeriod({
            suffix: 'sched_completed',
            startsAt: new Date(nowMs - 5 * 86400_000).toISOString(),
            endsAt: new Date(nowMs - 3 * 86400_000).toISOString(),
            location: 'Booth Selesai',
        });
        const completedAssignId = await insertAssign({
            periodId: completedEv.periodId,
            userId: spg1.id,
            startsAt: new Date(nowMs - 5 * 86400_000).toISOString(),
            endsAt: new Date(nowMs - 4 * 86400_000).toISOString(),
        });

        // 4. Upcoming pada event nonaktif untuk spg1 (tidak boleh muncul)
        const inactiveEv = await insertEventAndPeriod({
            suffix: 'sched_inactive',
            isActive: false,
            startsAt: new Date(nowMs + 4 * 86400_000).toISOString(),
            endsAt: new Date(nowMs + 5 * 86400_000).toISOString(),
            location: 'Booth Nonaktif',
        });
        await insertAssign({
            periodId: inactiveEv.periodId,
            userId: spg1.id,
            startsAt: new Date(nowMs + 4 * 86400_000).toISOString(),
            endsAt: new Date(nowMs + 5 * 86400_000).toISOString(),
        });

        // 5. Revoked upcoming untuk spg1 (tidak boleh muncul)
        const revokedEv = await insertEventAndPeriod({
            suffix: 'sched_revoked',
            startsAt: new Date(nowMs + 6 * 86400_000).toISOString(),
            endsAt: new Date(nowMs + 7 * 86400_000).toISOString(),
            location: 'Booth Dicabut',
        });
        await insertAssign({
            periodId: revokedEv.periodId,
            userId: spg1.id,
            startsAt: new Date(nowMs + 6 * 86400_000).toISOString(),
            endsAt: new Date(nowMs + 7 * 86400_000).toISOString(),
            revokedAt: new Date(nowMs - 60_000).toISOString(),
        });

        // 6. Ongoing milik spg2 (isolasi lintas SPG)
        await insertAssign({
            periodId: ongoingEv.periodId,
            userId: spg2.id,
            startsAt: new Date(nowMs - 1200_000).toISOString(),
            endsAt: new Date(nowMs + 3600_000).toISOString(),
        });

        // Default status=active -> [ongoing, upcoming] terurut starts_at ASC
        const defaultRes = await fetch(`${baseUrl}/api/v1/spg/assignments`, {
            headers: { Cookie: spg1Session.cookieHeader },
        });
        assert.equal(defaultRes.status, 200);
        const defaultBody = (await defaultRes.json()).data;
        assert.deepEqual(
            defaultBody.assignments.map((a) => a.id),
            [ongoingAssignId, upcomingAssignId]
        );
        assert.equal(defaultBody.assignments[0].is_active_now, true);
        assert.equal(defaultBody.assignments[0].status, 'ongoing');
        assert.equal(defaultBody.assignments[1].is_active_now, false);
        assert.equal(defaultBody.assignments[1].status, 'upcoming');
        assert.equal(defaultBody.pagination.total, 2);

        // Filter status=ongoing, upcoming, completed, all + sort_order=desc
        const ongoingRes = await fetch(`${baseUrl}/api/v1/spg/assignments?status=ongoing`, {
            headers: { Cookie: spg1Session.cookieHeader },
        });
        assert.deepEqual(
            (await ongoingRes.json()).data.assignments.map((a) => a.id),
            [ongoingAssignId]
        );

        const upcomingRes = await fetch(`${baseUrl}/api/v1/spg/assignments?status=upcoming`, {
            headers: { Cookie: spg1Session.cookieHeader },
        });
        assert.deepEqual(
            (await upcomingRes.json()).data.assignments.map((a) => a.id),
            [upcomingAssignId]
        );

        const completedRes = await fetch(`${baseUrl}/api/v1/spg/assignments?status=completed`, {
            headers: { Cookie: spg1Session.cookieHeader },
        });
        assert.deepEqual(
            (await completedRes.json()).data.assignments.map((a) => a.id),
            [completedAssignId]
        );

        const allDescRes = await fetch(
            `${baseUrl}/api/v1/spg/assignments?status=all&sort_order=desc`,
            { headers: { Cookie: spg1Session.cookieHeader } }
        );
        assert.deepEqual(
            (await allDescRes.json()).data.assignments.map((a) => a.id),
            [upcomingAssignId, ongoingAssignId, completedAssignId]
        );

        // SPG dengan hanya jadwal upcoming tetap mendapat 200 di /spg/assignments meski /spg/active-assignment false
        const activeCheckRes = await fetch(`${baseUrl}/api/v1/spg/active-assignment`, {
            headers: { Cookie: spgUpcomingSession.cookieHeader },
        });
        assert.equal(activeCheckRes.status, 200);
        assert.equal((await activeCheckRes.json()).data.has_active_assignment, false);

        const schedOnlyUpcomingRes = await fetch(`${baseUrl}/api/v1/spg/assignments`, {
            headers: { Cookie: spgUpcomingSession.cookieHeader },
        });
        assert.equal(schedOnlyUpcomingRes.status, 200);
        const schedOnlyUpcomingBody = (await schedOnlyUpcomingRes.json()).data;
        assert.deepEqual(
            schedOnlyUpcomingBody.assignments.map((a) => a.id),
            [onlyUpcomingAssignId]
        );
        assert.equal(schedOnlyUpcomingBody.assignments[0].is_active_now, false);
        assert.equal(schedOnlyUpcomingBody.assignments[0].status, 'upcoming');
    });

    it('Events & Event Periods: date-only ends_at 00:00 WIB next day, inactive event guard, Range Mutation Guard, audit, & rollback', async () => {
        const owner = await createTestUser({ suffix: 'evt_owner', role: 'SUPERADMIN' });
        const spg = await createTestUser({ suffix: 'evt_spg', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);

        const evRes = await fetch(`${baseUrl}/api/v1/events`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                name: `${TEST_PREFIX} Bazaar Ramadhan`,
                description: 'Booth roti manis',
            }),
        });
        assert.equal(evRes.status, 201);
        const ev = (await evRes.json()).data.event;
        createdEventIds.add(ev.id);

        // Date-only range 2026-06-01 .. 2026-06-03 -> ends_at = 2026-06-04T00:00:00+07:00 (2026-06-03T17:00:00.000Z)
        const periodRes = await fetch(`${baseUrl}/api/v1/event-periods`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                event_id: ev.id,
                starts_at: '2026-06-01',
                ends_at: '2026-06-03',
                location: 'Mall Margocity',
            }),
        });
        assert.equal(periodRes.status, 201);
        const period = (await periodRes.json()).data.period;
        createdPeriodIds.add(period.id);
        assert.equal(new Date(period.starts_at).toISOString(), '2026-05-31T17:00:00.000Z');
        assert.equal(new Date(period.ends_at).toISOString(), '2026-06-03T17:00:00.000Z');

        // Buat penugasan penuh untuk periode tersebut
        const assignRes = await fetch(`${baseUrl}/api/v1/event-assignments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                period_id: period.id,
                user_id: spg.id,
            }),
        });
        assert.equal(assignRes.status, 201);
        const assignment = (await assignRes.json()).data.assignment;
        createdAssignmentIds.add(assignment.id);

        // Range Mutation Guard: perkecil periode saat assignment aktif masih butuh full range -> 409
        const shrinkFail = await fetch(`${baseUrl}/api/v1/event-periods/${period.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                ends_at: '2026-06-02',
                version: 1,
            }),
        });
        assert.equal(shrinkFail.status, 409);

        // Revoke assignment, lalu perkecil periode -> 200
        const revRes = await fetch(`${baseUrl}/api/v1/event-assignments/${assignment.id}/revoke`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ version: 1 }),
        });
        assert.equal(revRes.status, 200);

        const shrinkOk = await fetch(`${baseUrl}/api/v1/event-periods/${period.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                ends_at: '2026-06-02',
                location: 'Mall Margocity Atrium',
                version: 1,
            }),
        });
        assert.equal(shrinkOk.status, 200);
        const updatedPeriod = (await shrinkOk.json()).data.period;
        assert.equal(new Date(updatedPeriod.ends_at).toISOString(), '2026-06-02T17:00:00.000Z');
        assert.equal(updatedPeriod.version, 2);

        // Dependensi eksternal menolak shrink periode -> 409
        const depApp = app.createApp({
            checkPeriodExternalDependencies: async () => ({
                ok: false,
                reason: 'Terdapat alokasi stok harian event di luar rentang periode baru.',
            }),
        });
        await depApp.init();
        const depServer = await startTestServer(depApp);
        try {
            const depFail = await fetch(`${depServer.baseUrl}/api/v1/event-periods/${period.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    ends_at: '2026-06-01',
                    version: 2,
                }),
            });
            assert.equal(depFail.status, 409);
        } finally {
            await depServer.close();
        }

        // Nonaktifkan event -> buat periode baru di event tersebut ditolak 400
        const deactEv = await fetch(`${baseUrl}/api/v1/events/${ev.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ is_active: false, version: 1 }),
        });
        assert.equal(deactEv.status, 200);

        const failCreatePeriod = await fetch(`${baseUrl}/api/v1/event-periods`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                event_id: ev.id,
                starts_at: '2026-07-01',
                ends_at: '2026-07-02',
                location: 'Hall B',
            }),
        });
        assert.equal(failCreatePeriod.status, 400);

        // Rollback atomik saat recordAuditLog gagal
        const failingEventService = createEventService({
            db: { query: (t, p) => pool.query(t, p), pool },
            auditService: {
                recordAuditLog: async () => {
                    throw new Error('Simulasi gagal audit event');
                },
            },
        });
        await assert.rejects(
            () =>
                failingEventService.createEvent({
                    actorId: owner.id,
                    actorSessionId: ownerSession.sessionId,
                    data: { name: `${TEST_PREFIX} Rollback Event` },
                }),
            /Simulasi gagal audit event/
        );
        const { rows: rbEv } = await pool.query('SELECT id FROM public.events WHERE name = $1', [
            `${TEST_PREFIX} Rollback Event`,
        ]);
        assert.equal(rbEv.length, 0);
    });

    it('PostgreSQL EXCLUDE USING gist (23P01): tolak overlap same-period & cross-period, izinkan adjacent [t1,t2)+[t2,t3), & izinkan ulang setelah revoke', async () => {
        const owner = await createTestUser({ suffix: 'excl_owner', role: 'SUPERADMIN' });
        const spg = await createTestUser({ suffix: 'excl_spg', role: 'SPG' });
        const admin = await createTestUser({ suffix: 'excl_admin', role: 'ADMIN' });
        const inactiveSpg = await createTestUser({
            suffix: 'excl_inact_spg',
            role: 'SPG',
            isActive: false,
        });
        const ownerSession = await insertActiveSession(owner.id);

        const evRes = await fetch(`${baseUrl}/api/v1/events`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Exclusion Event` }),
        });
        const ev = (await evRes.json()).data.event;
        createdEventIds.add(ev.id);

        const p1Res = await fetch(`${baseUrl}/api/v1/event-periods`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                event_id: ev.id,
                starts_at: '2026-08-01T08:00:00+07:00',
                ends_at: '2026-08-10T20:00:00+07:00',
                location: 'Lokasi 1',
            }),
        });
        const p1 = (await p1Res.json()).data.period;
        createdPeriodIds.add(p1.id);

        const p2Res = await fetch(`${baseUrl}/api/v1/event-periods`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                event_id: ev.id,
                starts_at: '2026-08-03T08:00:00+07:00',
                ends_at: '2026-08-08T20:00:00+07:00',
                location: 'Lokasi 2',
            }),
        });
        const p2 = (await p2Res.json()).data.period;
        createdPeriodIds.add(p2.id);

        // Non-SPG, inactive SPG, & out-of-period ditolak 400
        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/event-assignments`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ period_id: p1.id, user_id: admin.id }),
                })
            ).status,
            400
        );
        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/event-assignments`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ period_id: p1.id, user_id: inactiveSpg.id }),
                })
            ).status,
            400
        );
        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/event-assignments`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        period_id: p1.id,
                        user_id: spg.id,
                        starts_at: '2026-08-01T07:00:00+07:00',
                        ends_at: '2026-08-02T17:00:00+07:00',
                    }),
                })
            ).status,
            400
        );

        // Slot A: [Aug 2 09:00, Aug 4 17:00)
        const a1Res = await fetch(`${baseUrl}/api/v1/event-assignments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                period_id: p1.id,
                user_id: spg.id,
                starts_at: '2026-08-02T09:00:00+07:00',
                ends_at: '2026-08-04T17:00:00+07:00',
            }),
        });
        assert.equal(a1Res.status, 201);
        const a1 = (await a1Res.json()).data.assignment;
        createdAssignmentIds.add(a1.id);
        assert.equal(a1.assigned_by, owner.id);
        assert.equal(a1.assigned_by_username, owner.username);
        assert.equal(a1.spg.username, spg.username);
        assert.equal(a1.period.event_name, `${TEST_PREFIX} Exclusion Event`);

        // Adjacent half-open Slot B di p2: [Aug 4 17:00, Aug 6 17:00) -> SUKSES (201)
        const a2Res = await fetch(`${baseUrl}/api/v1/event-assignments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                period_id: p2.id,
                user_id: spg.id,
                starts_at: '2026-08-04T17:00:00+07:00',
                ends_at: '2026-08-06T17:00:00+07:00',
            }),
        });
        assert.equal(a2Res.status, 201);
        const a2 = (await a2Res.json()).data.assignment;
        createdAssignmentIds.add(a2.id);

        // Overlap di p2 dengan Slot A: [Aug 3 10:00, Aug 4 12:00) -> 409 (PG 23P01)
        const overlapRes = await fetch(`${baseUrl}/api/v1/event-assignments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                period_id: p2.id,
                user_id: spg.id,
                starts_at: '2026-08-03T10:00:00+07:00',
                ends_at: '2026-08-04T12:00:00+07:00',
            }),
        });
        assert.equal(overlapRes.status, 409);

        // Patch Slot B memperlebar ke kiri sehingga menabrak Slot A -> 409
        const patchOverlap = await fetch(`${baseUrl}/api/v1/event-assignments/${a2.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                starts_at: '2026-08-04T16:00:00+07:00',
                version: 1,
            }),
        });
        assert.equal(patchOverlap.status, 409);

        // Revoke Slot A -> re-revoke 409, patch revoked 409, tetapi buat penugasan baru di rentang Slot A -> 201!
        const revA1 = await fetch(`${baseUrl}/api/v1/event-assignments/${a1.id}/revoke`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ version: 1 }),
        });
        assert.equal(revA1.status, 200);
        const revA1Body = (await revA1.json()).data.assignment;
        assert.equal(revA1Body.assigned_by_username, owner.username);
        assert.equal(revA1Body.spg.username, spg.username);
        assert.equal(revA1Body.period.id, p1.id);

        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/event-assignments/${a1.id}/revoke`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 2 }),
                })
            ).status,
            409
        );

        assert.equal(
            (
                await fetch(`${baseUrl}/api/v1/event-assignments/${a1.id}`, {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: '2026-08-04T12:00:00+07:00',
                        version: 2,
                    }),
                })
            ).status,
            409
        );

        const recreateOverlap = await fetch(`${baseUrl}/api/v1/event-assignments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                period_id: p2.id,
                user_id: spg.id,
                starts_at: '2026-08-03T10:00:00+07:00',
                ends_at: '2026-08-04T12:00:00+07:00',
            }),
        });
        assert.equal(recreateOverlap.status, 201);
        createdAssignmentIds.add((await recreateOverlap.json()).data.assignment.id);
    });

    it('Live GET /spg/active-assignment & requireActiveEventAssignment middleware: aktif, future, expired, revoked, parent nonaktif, & allowSuperadminBypass', async () => {
        const owner = await createTestUser({ suffix: 'live_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'live_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'live_spg', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        const probeApp = app.createApp({
            onConfigureRoutes: (expressApp, deps) => {
                expressApp.get(
                    '/api/v1/_test/spg-guard',
                    deps.authMiddleware.requireAuth(),
                    deps.eventAssignmentMiddleware.requireActiveEventAssignment(),
                    (req, res) =>
                        res.status(200).json({ status: 'success', data: req.activeAssignment })
                );
                expressApp.get(
                    '/api/v1/_test/pos-or-owner',
                    deps.authMiddleware.requireAuth(),
                    deps.eventAssignmentMiddleware.requireActiveEventAssignment({
                        allowSuperadminBypass: true,
                    }),
                    (req, res) =>
                        res.status(200).json({ status: 'success', data: req.activeAssignment })
                );
            },
        });
        await probeApp.init();
        const probeServer = await startTestServer(probeApp);

        try {
            const evRes = await fetch(`${probeServer.baseUrl}/api/v1/events`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ name: `${TEST_PREFIX} Live Event` }),
            });
            const ev = (await evRes.json()).data.event;
            createdEventIds.add(ev.id);

            const now = Date.now();
            const periodRes = await fetch(`${probeServer.baseUrl}/api/v1/event-periods`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    event_id: ev.id,
                    starts_at: new Date(now - 3600_000).toISOString(),
                    ends_at: new Date(now + 7200_000).toISOString(),
                    location: 'Atrium Live',
                }),
            });
            const period = (await periodRes.json()).data.period;
            createdPeriodIds.add(period.id);

            // 1) Future assignment -> belum aktif
            const futureRes = await fetch(`${probeServer.baseUrl}/api/v1/event-assignments`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    period_id: period.id,
                    user_id: spg.id,
                    starts_at: new Date(now + 1800_000).toISOString(),
                    ends_at: new Date(now + 5400_000).toISOString(),
                }),
            });
            const futureAssign = (await futureRes.json()).data.assignment;
            createdAssignmentIds.add(futureAssign.id);

            assert.equal(
                (
                    await fetch(`${probeServer.baseUrl}/api/v1/_test/spg-guard`, {
                        headers: { Cookie: spgSession.cookieHeader },
                    })
                ).status,
                403
            );

            // 2) Ubah menjadi jendela aktif saat ini
            const makeActiveRes = await fetch(
                `${probeServer.baseUrl}/api/v1/event-assignments/${futureAssign.id}`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        starts_at: new Date(now - 600_000).toISOString(),
                        version: 1,
                    }),
                }
            );
            assert.equal(makeActiveRes.status, 200);
            const activeUpdated = (await makeActiveRes.json()).data.assignment;
            assert.equal(activeUpdated.assigned_by_username, owner.username);
            assert.equal(activeUpdated.spg.username, spg.username);
            assert.equal(activeUpdated.period.location, 'Atrium Live');

            const spgActiveRes = await fetch(`${probeServer.baseUrl}/api/v1/spg/active-assignment`, {
                headers: { Cookie: spgSession.cookieHeader },
            });
            assert.equal(spgActiveRes.status, 200);
            const spgActiveBody = await spgActiveRes.json();
            assert.equal(spgActiveBody.data.has_active_assignment, true);
            assert.equal(spgActiveBody.data.assignment.id, futureAssign.id);
            assert.equal(spgActiveBody.data.assignment.period.location, 'Atrium Live');

            const guardOk = await fetch(`${probeServer.baseUrl}/api/v1/_test/spg-guard`, {
                headers: { Cookie: spgSession.cookieHeader },
            });
            assert.equal(guardOk.status, 200);
            assert.equal((await guardOk.json()).data.id, futureAssign.id);

            // Verifikasi verifyActiveEventAssignmentInTx pada PostgreSQL TX nyata (cocok vs periodId salah)
            const txClient = await pool.connect();
            try {
                await txClient.query('BEGIN ISOLATION LEVEL READ COMMITTED');
                const verifiedTx = await app.locals.eventAssignmentService.verifyActiveEventAssignmentInTx(
                    txClient,
                    { userId: spg.id, periodId: period.id }
                );
                assert.equal(verifiedTx.id, futureAssign.id);

                await assert.rejects(
                    () =>
                        app.locals.eventAssignmentService.verifyActiveEventAssignmentInTx(txClient, {
                            userId: spg.id,
                            periodId: randomUUID(),
                        }),
                    (err) => err.statusCode === 403
                );
                await txClient.query('COMMIT');
            } catch (err) {
                await txClient.query('ROLLBACK').catch(() => {});
                throw err;
            } finally {
                txClient.release();
            }

            // allowSuperadminBypass: SUPERADMIN 200 (null), ADMIN tetap 403
            const ownerBypass = await fetch(`${probeServer.baseUrl}/api/v1/_test/pos-or-owner`, {
                headers: { Cookie: ownerSession.cookieHeader },
            });
            assert.equal(ownerBypass.status, 200);
            assert.equal((await ownerBypass.json()).data, null);

            assert.equal(
                (
                    await fetch(`${probeServer.baseUrl}/api/v1/_test/pos-or-owner`, {
                        headers: { Cookie: adminSession.cookieHeader },
                    })
                ).status,
                403
            );

            // 3) Parent event dinonaktifkan -> SPG kehilangan akses aktif & updateAssignment ditolak 400
            const evOffRes = await fetch(`${probeServer.baseUrl}/api/v1/events/${ev.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ is_active: false, version: 1 }),
            });
            assert.equal(evOffRes.status, 200);

            const updateDuringInactiveEv = await fetch(
                `${probeServer.baseUrl}/api/v1/event-assignments/${futureAssign.id}`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: new Date(now + 4800_000).toISOString(),
                        version: 2,
                    }),
                }
            );
            assert.equal(updateDuringInactiveEv.status, 400);

            const afterEvOff = await fetch(`${probeServer.baseUrl}/api/v1/spg/active-assignment`, {
                headers: { Cookie: spgSession.cookieHeader },
            });
            assert.equal(afterEvOff.status, 200);
            assert.equal((await afterEvOff.json()).data.has_active_assignment, false);
            assert.equal(
                (
                    await fetch(`${probeServer.baseUrl}/api/v1/_test/spg-guard`, {
                        headers: { Cookie: spgSession.cookieHeader },
                    })
                ).status,
                403
            );

            // Re-enable event -> aktif kembali (200)
            const evOnRes = await fetch(`${probeServer.baseUrl}/api/v1/events/${ev.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ is_active: true, version: 2 }),
            });
            assert.equal(evOnRes.status, 200);
            assert.equal(
                (
                    await fetch(`${probeServer.baseUrl}/api/v1/_test/spg-guard`, {
                        headers: { Cookie: spgSession.cookieHeader },
                    })
                ).status,
                200
            );

            // 4) Expired assignment -> 403
            const expireRes = await fetch(
                `${probeServer.baseUrl}/api/v1/event-assignments/${futureAssign.id}`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        starts_at: new Date(now - 3600_000).toISOString(),
                        ends_at: new Date(now - 1000).toISOString(),
                        version: 2,
                    }),
                }
            );
            assert.equal(expireRes.status, 200);
            assert.equal(
                (
                    await fetch(`${probeServer.baseUrl}/api/v1/_test/spg-guard`, {
                        headers: { Cookie: spgSession.cookieHeader },
                    })
                ).status,
                403
            );

            // 5) Assignment baru lalu dicabut (POST /revoke) -> /spg/active-assignment false & _test/spg-guard 403 + TX check 403
            const revTargetRes = await fetch(`${probeServer.baseUrl}/api/v1/event-assignments`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    period_id: period.id,
                    user_id: spg.id,
                    starts_at: new Date(now - 1000).toISOString(),
                    ends_at: new Date(now + 3600_000).toISOString(),
                }),
            });
            assert.equal(revTargetRes.status, 201);
            const revTarget = (await revTargetRes.json()).data.assignment;
            createdAssignmentIds.add(revTarget.id);

            assert.equal(
                (
                    await fetch(`${probeServer.baseUrl}/api/v1/_test/spg-guard`, {
                        headers: { Cookie: spgSession.cookieHeader },
                    })
                ).status,
                200
            );

            const doRevoke = await fetch(
                `${probeServer.baseUrl}/api/v1/event-assignments/${revTarget.id}/revoke`,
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
            assert.equal(doRevoke.status, 200);

            const afterRevokeLive = await fetch(
                `${probeServer.baseUrl}/api/v1/spg/active-assignment`,
                { headers: { Cookie: spgSession.cookieHeader } }
            );
            assert.equal(afterRevokeLive.status, 200);
            const afterRevokeBody = await afterRevokeLive.json();
            assert.equal(afterRevokeBody.data.has_active_assignment, false);
            assert.equal(afterRevokeBody.data.assignment, null);

            assert.equal(
                (
                    await fetch(`${probeServer.baseUrl}/api/v1/_test/spg-guard`, {
                        headers: { Cookie: spgSession.cookieHeader },
                    })
                ).status,
                403
            );

            const txClientRevoked = await pool.connect();
            try {
                await txClientRevoked.query('BEGIN ISOLATION LEVEL READ COMMITTED');
                await assert.rejects(
                    () =>
                        app.locals.eventAssignmentService.verifyActiveEventAssignmentInTx(
                            txClientRevoked,
                            { userId: spg.id }
                        ),
                    (err) => err.statusCode === 403
                );
                await txClientRevoked.query('COMMIT');
            } catch (err) {
                await txClientRevoked.query('ROLLBACK').catch(() => {});
                throw err;
            } finally {
                txClientRevoked.release();
            }
        } finally {
            await probeServer.close();
        }
    });

    it('Concurrency Race Tests: (1) parallel POST EXCLUDE USING gist (201 vs 409), (2) PATCH shrink period vs POST assignment (200 vs 400), (2b) POST assignment vs PATCH shrink period (201 vs 409), & (3) parallel revoke (200 vs 409)', async () => {
        const owner = await createTestUser({ suffix: 'race_owner', role: 'SUPERADMIN' });
        const spg = await createTestUser({ suffix: 'race_spg', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);

        const evId = randomUUID();
        await pool.query('INSERT INTO public.events (id, name) VALUES ($1, $2)', [
            evId,
            `${TEST_PREFIX} Race Event`,
        ]);
        createdEventIds.add(evId);

        const periodId = randomUUID();
        await pool.query(
            `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
             VALUES ($1, $2, '2026-09-01T00:00:00Z', '2026-09-10T00:00:00Z', 'Race Hall')`,
            [periodId, evId]
        );
        createdPeriodIds.add(periodId);

        async function runTwoWayRace({ triggerMatcher, runPair, assertPair }) {
            const raceAppName = `ak_bakery_evt_race_${Date.now()}_${randomUUID().slice(0, 6)}`;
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
                unconfirmedRaceEvents.add(evId);
                unconfirmedRacePeriods.add(periodId);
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
                        unconfirmedRaceEvents.delete(evId);
                        unconfirmedRacePeriods.delete(periodId);
                        unconfirmedRaceAssignments.clear();
                    }
                }
            }
        }

        // Race 1: 2 parallel POST /api/v1/event-assignments dengan rentang bertumpuk -> PG GiST block + 23P01
        await runTwoWayRace({
            triggerMatcher: (sql) => sql.includes('INSERT INTO public.event_assignments'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const req1 = fetch(`${raceBaseUrl}/api/v1/event-assignments`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        period_id: periodId,
                        user_id: spg.id,
                        starts_at: '2026-09-02T00:00:00Z',
                        ends_at: '2026-09-05T00:00:00Z',
                    }),
                });
                requests.push(req1);

                await waitWithTimeout(firstHeld.promise, 4000, 'req1 INSERT event_assignments');

                const req2 = fetch(`${raceBaseUrl}/api/v1/event-assignments`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        period_id: periodId,
                        user_id: spg.id,
                        starts_at: '2026-09-04T00:00:00Z',
                        ends_at: '2026-09-06T00:00:00Z',
                    }),
                });
                requests.push(req2);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([req1, req2]);
            },
            assertPair: async (res1, res2) => {
                assert.deepEqual([res1.status, res2.status].sort(), [201, 409]);
                const { rows } = await pool.query(
                    'SELECT id FROM public.event_assignments WHERE period_id = $1 AND revoked_at IS NULL',
                    [periodId]
                );
                assert.equal(rows.length, 1);
                createdAssignmentIds.add(rows[0].id);
            },
        });

        // Race 2: PATCH shrink event_periods (FOR UPDATE) vs POST assignment di slot terbuang (FOR SHARE on event_periods)
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                // Shrink period from [Sep 1, Sep 10) to [Sep 1, Sep 6) (masih mencakup existing [Sep 2, Sep 5))
                const reqPatch = fetch(`${raceBaseUrl}/api/v1/event-periods/${periodId}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: '2026-09-06T00:00:00Z',
                        version: 1,
                    }),
                });
                requests.push(reqPatch);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqPatch FOR UPDATE event_periods');

                // POST mencoba membuat penugasan baru di [Sep 7, Sep 9) yang baru saja dipotong
                const reqPost = fetch(`${raceBaseUrl}/api/v1/event-assignments`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        period_id: periodId,
                        user_id: spg.id,
                        starts_at: '2026-09-07T00:00:00Z',
                        ends_at: '2026-09-09T00:00:00Z',
                    }),
                });
                requests.push(reqPost);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqPatch, reqPost]);
            },
            assertPair: async (resPatch, resPost) => {
                assert.equal(resPatch.status, 200);
                assert.equal(resPost.status, 400);
                const { rows } = await pool.query(
                    'SELECT id FROM public.event_assignments WHERE period_id = $1 AND ends_at > $2',
                    [periodId, '2026-09-06T00:00:00Z']
                );
                assert.equal(rows.length, 0);
            },
        });

        // Race 2b: POST assignment (FOR SHARE on event_periods) vs PATCH shrink event_periods (FOR UPDATE) -> 201 vs 409
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_periods') &&
                sql.includes('FOR SHARE') &&
                sql.includes('starts_at'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const reqPost = fetch(`${raceBaseUrl}/api/v1/event-assignments`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        period_id: periodId,
                        user_id: spg.id,
                        starts_at: '2026-09-05T12:00:00Z',
                        ends_at: '2026-09-06T00:00:00Z',
                    }),
                });
                requests.push(reqPost);

                await waitWithTimeout(firstHeld.promise, 4000, 'reqPost FOR SHARE event_periods');

                // PATCH mencoba menyusutkan periode menjadi berakhir 2026-09-05T06:00:00Z (memotong slot baru reqPost)
                const reqPatch = fetch(`${raceBaseUrl}/api/v1/event-periods/${periodId}`, {
                    method: 'PATCH',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({
                        ends_at: '2026-09-05T06:00:00Z',
                        version: 2,
                    }),
                });
                requests.push(reqPatch);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([reqPost, reqPatch]);
            },
            assertPair: async (resPost, resPatch) => {
                assert.equal(resPost.status, 201);
                assert.equal(resPatch.status, 409);
                const created = (await resPost.json()).data.assignment;
                createdAssignmentIds.add(created.id);
            },
        });

        // Race 3: 2 parallel POST /event-assignments/:id/revoke dengan version: 1 -> 1x 200, 1x 409
        const [activeAssignId] = [...createdAssignmentIds];
        await runTwoWayRace({
            triggerMatcher: (sql) =>
                sql.includes('FROM public.event_assignments') && sql.includes('FOR UPDATE'),
            runPair: async ({ raceBaseUrl, abortController, requests, firstHeld, releaseFirst, raceAppName }) => {
                const req1 = fetch(`${raceBaseUrl}/api/v1/event-assignments/${activeAssignId}/revoke`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1 }),
                });
                requests.push(req1);

                await waitWithTimeout(firstHeld.promise, 4000, 'req1 FOR UPDATE event_assignments');

                const req2 = fetch(`${raceBaseUrl}/api/v1/event-assignments/${activeAssignId}/revoke`, {
                    method: 'POST',
                    signal: raceSignal(abortController, 5000),
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: ownerSession.cookieHeader,
                    },
                    body: JSON.stringify({ version: 1 }),
                });
                requests.push(req2);

                await waitForBlockedBackend(raceAppName, 4000);
                releaseFirst.resolve();

                return Promise.all([req1, req2]);
            },
            assertPair: async (res1, res2) => {
                assert.deepEqual([res1.status, res2.status].sort(), [200, 409]);
            },
        });
    });

    it('GET /api/v1/event-assignments?include_summary=true mengagregasi sales POSTED per SPG tanpa double-count multi-item & sisa stok booth', async () => {
        const owner = await createTestUser({ suffix: 'sum_owner', role: 'SUPERADMIN' });
        const spg1 = await createTestUser({ suffix: 'sum_spg1', role: 'SPG' });
        const spg2 = await createTestUser({ suffix: 'sum_spg2', role: 'SPG' });
        const ownerSession = await insertActiveSession(owner.id);

        let catId;
        let prod1Id;
        let prod2Id;
        const channelId = randomUUID();
        const salePostedId = randomUUID();
        const saleVoidId = randomUUID();

        const nowMs = Date.now();
        const activeStart = new Date(nowMs - 2 * 3600 * 1000).toISOString();
        const activeEnd = new Date(nowMs + 4 * 3600 * 1000).toISOString();

        const evRes = await fetch(`${baseUrl}/api/v1/events`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ name: `${TEST_PREFIX} Summary Event` }),
        });
        assert.equal(evRes.status, 201);
        const ev = (await evRes.json()).data.event;
        createdEventIds.add(ev.id);

        const pRes = await fetch(`${baseUrl}/api/v1/event-periods`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                event_id: ev.id,
                starts_at: activeStart,
                ends_at: activeEnd,
                location: 'Booth Summary',
            }),
        });
        assert.equal(pRes.status, 201);
        const period = (await pRes.json()).data.period;
        createdPeriodIds.add(period.id);

        for (const spg of [spg1, spg2]) {
            const aRes = await fetch(`${baseUrl}/api/v1/event-assignments`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    period_id: period.id,
                    user_id: spg.id,
                }),
            });
            assert.equal(aRes.status, 201);
            createdAssignmentIds.add((await aRes.json()).data.assignment.id);
        }

        try {
            const catRes = await fetch(`${baseUrl}/api/v1/product-categories`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ name: `${TEST_PREFIX} Cat Summary` }),
            });
            assert.equal(catRes.status, 201);
            catId = (await catRes.json()).data.category.id;

            const p1Res = await fetch(`${baseUrl}/api/v1/products`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    product_category_id: catId,
                    name: `${TEST_PREFIX} P1`,
                    retail_price: 15000,
                    hpp: 7000,
                    is_active: true,
                    can_sell_individually: true,
                }),
            });
            assert.equal(p1Res.status, 201);
            prod1Id = (await p1Res.json()).data.product.id;

            const p2Res = await fetch(`${baseUrl}/api/v1/products`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    product_category_id: catId,
                    name: `${TEST_PREFIX} P2`,
                    retail_price: 10000,
                    hpp: 4000,
                    is_active: true,
                    can_sell_individually: true,
                }),
            });
            assert.equal(p2Res.status, 201);
            prod2Id = (await p2Res.json()).data.product.id;

            const { rows: phRows } = await pool.query(
                `SELECT id, product_id
                 FROM public.product_price_histories
                 WHERE product_id = ANY($1::uuid[])`,
                [[prod1Id, prod2Id]]
            );
            const phByProd = new Map(phRows.map((r) => [r.product_id, r.id]));

            await pool.query(
                `INSERT INTO public.sales_channels (id, name, channel_kind, is_active)
                 VALUES ($1, $2, 'EVENT', true)`,
                [channelId, `${TEST_PREFIX} Event Channel`]
            );

            // Multi-item POSTED sale by spg1: total_amount = 50000 (2x15000 + 2x10000 = 4 items)
            await pool.query(
                `INSERT INTO public.sales (
                    id, entry_mode, channel_id, period_id, transaction_date, transaction_at, timing_basis,
                    payment_method, total_amount, status, created_by
                 ) VALUES (
                    $1, 'SPG_POS', $2, $3, CURRENT_DATE, now(), 'EXACT', 'TUNAI', 50000.00, 'POSTED', $4
                 )`,
                [salePostedId, channelId, period.id, spg1.id]
            );
            await pool.query(
                `INSERT INTO public.sale_items (
                    sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total,
                    product_price_history_id, hpp_basis
                 ) VALUES
                    ($1, $2, 2, 15000.00, 7000.00, 30000.00, 14000.00, $4, 'HISTORY'),
                    ($1, $3, 2, 10000.00, 4000.00, 20000.00, 8000.00, $5, 'HISTORY')`,
                [salePostedId, prod1Id, prod2Id, phByProd.get(prod1Id), phByProd.get(prod2Id)]
            );

            // VOID sale by spg1 -> must NOT be counted
            await pool.query(
                `INSERT INTO public.sales (
                    id, entry_mode, channel_id, period_id, transaction_date, transaction_at, timing_basis,
                    payment_method, total_amount, status, created_by, voided_by, voided_at, void_reason
                 ) VALUES (
                    $1, 'SPG_POS', $2, $3, CURRENT_DATE, now(), 'EXACT', 'TUNAI', 99000.00, 'VOID', $4, $5, now(), 'Salah input'
                 )`,
                [saleVoidId, channelId, period.id, spg1.id, owner.id]
            );
            await pool.query(
                `INSERT INTO public.sale_items (
                    sale_id, product_id, quantity, unit_price, unit_hpp, subtotal, hpp_total,
                    product_price_history_id, hpp_basis
                 ) VALUES ($1, $2, 5, 19800.00, 7000.00, 99000.00, 35000.00, $3, 'HISTORY')`,
                [saleVoidId, prod1Id, phByProd.get(prod1Id)]
            );

            // Daily stocks on period (8 + 5 = 13 remaining pcs)
            await pool.query(
                `INSERT INTO public.event_daily_stocks (period_id, stock_date, product_id, initial_stock, real_time_stock)
                 VALUES ($1, (now() AT TIME ZONE 'Asia/Jakarta')::date, $2, 10, 8),
                        ($1, (now() AT TIME ZONE 'Asia/Jakarta')::date, $3, 7, 5)`,
                [period.id, prod1Id, prod2Id]
            );

            // Default (without include_summary) -> performance_summary omitted
            const defaultRes = await fetch(
                `${baseUrl}/api/v1/event-assignments?period_id=${period.id}`,
                { headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader } }
            );
            assert.equal(defaultRes.status, 200);
            const defaultAssignments = (await defaultRes.json()).data.assignments;
            assert.equal(defaultAssignments.length, 2);
            assert.equal('performance_summary' in defaultAssignments[0], false);

            // Invalid include_summary=invalid -> 400
            const badRes = await fetch(
                `${baseUrl}/api/v1/event-assignments?period_id=${period.id}&include_summary=invalid`,
                { headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader } }
            );
            assert.equal(badRes.status, 400);

            // include_summary=true -> accurate totals without double-counting total_amount
            const sumRes = await fetch(
                `${baseUrl}/api/v1/event-assignments?period_id=${period.id}&include_summary=true`,
                { headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader } }
            );
            assert.equal(sumRes.status, 200);
            const sumAssignments = (await sumRes.json()).data.assignments;
            const byUser = new Map(sumAssignments.map((a) => [a.user_id, a.performance_summary]));

            assert.equal(byUser.get(spg1.id).total_revenue, '50000.00');
            assert.equal(byUser.get(spg1.id).total_items_sold, 4);
            assert.equal(byUser.get(spg1.id).total_transactions, 1);
            assert.equal(byUser.get(spg1.id).remaining_stock_pcs, 13);
            assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(byUser.get(spg1.id).remaining_stock_date));

            assert.deepEqual(byUser.get(spg2.id), {
                total_revenue: '0.00',
                total_items_sold: 0,
                total_transactions: 0,
                remaining_stock_pcs: 13,
                remaining_stock_date: byUser.get(spg1.id).remaining_stock_date,
            });
        } finally {
            await pool.query('DELETE FROM public.sale_items WHERE sale_id = ANY($1::uuid[])', [[salePostedId, saleVoidId]]);
            await pool.query('DELETE FROM public.sales WHERE id = ANY($1::uuid[])', [[salePostedId, saleVoidId]]);
            await pool.query('DELETE FROM public.sales_channels WHERE id = $1', [channelId]);
            await pool.query('DELETE FROM public.event_daily_stocks WHERE period_id = $1', [period.id]);
            const prodIds = [prod1Id, prod2Id].filter(Boolean);
            if (prodIds.length > 0) {
                await pool.query('DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])', [prodIds]);
                await pool.query('DELETE FROM public.products WHERE id = ANY($1::uuid[])', [prodIds]);
            }
            if (catId) {
                await pool.query('DELETE FROM public.product_categories WHERE id = $1', [catId]);
            }
        }
    });
});