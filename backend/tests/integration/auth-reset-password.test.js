const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const app = require('../../src/app');
const { loadMailConfig } = require('../../src/config/mail.config');
const { createMailProvider } = require('../../src/services/mailProvider.service');
const { hashPassword, verifyPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_rp_${Date.now()}`;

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

function raceSignal(abortController, timeoutMs = 6000) {
    return AbortSignal.any([abortController.signal, AbortSignal.timeout(timeoutMs)]);
}

async function connectWithTimeout(targetPool, timeoutMs, label) {
    let timedOut = false;
    const connectPromise = targetPool.connect().then((client) => {
        if (timedOut) {
            client.release();
        }
        return client;
    });
    return waitWithTimeout(connectPromise, timeoutMs, label).catch((err) => {
        timedOut = true;
        throw err;
    });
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

async function teardownRaceTest({
    requests,
    abortController,
    racePool,
    raceAppName,
    raceServer,
    userIds,
    unconfirmedRaceUsers,
}) {
    const activeRequests = requests.filter(Boolean);
    if (activeRequests.length > 0) {
        try {
            await waitWithTimeout(
                Promise.allSettled(activeRequests),
                3000,
                'pembersihan request in-flight'
            );
        } catch {
            abortController.abort();
        }
    }

    let closeErr = null;
    try {
        await closeServer(raceServer);
    } catch (err) {
        closeErr = err;
    }

    let dbConfirmed = !racePool;
    let dbTeardownErr = null;

    if (racePool) {
        const endPromise = racePool.end();
        try {
            await waitWithTimeout(endPromise, 3000, 'racePool.end()');
            dbConfirmed = true;
        } catch {
            abortController.abort();
            try {
                await confirmTerminateRaceBackends(raceAppName);
                await waitWithTimeout(endPromise, 3000, 'racePool.end() setelah terminasi');
                if (activeRequests.length > 0) {
                    await waitWithTimeout(
                        Promise.allSettled(activeRequests),
                        2000,
                        'drain request setelah terminasi'
                    ).catch(() => {});
                }
                dbConfirmed = true;
            } catch (err) {
                dbTeardownErr = err;
            }
        }
    }

    if (Array.isArray(userIds) && unconfirmedRaceUsers) {
        for (const uid of userIds) {
            if (dbConfirmed) {
                unconfirmedRaceUsers.delete(uid);
            } else {
                unconfirmedRaceUsers.set(
                    uid,
                    dbTeardownErr || new Error(`Teardown race (${raceAppName}) tidak terkonfirmasi`)
                );
            }
        }
    }

    if (closeErr) throw closeErr;
    if (dbTeardownErr) throw dbTeardownErr;
}

async function waitForBlockedBackend(blockerPid, applicationName, { minBlocked = 1, timeoutMs = 4000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const { rows } = await pool.query(
            `SELECT pid, wait_event_type, wait_event, pg_blocking_pids(pid) AS blocking_pids
       FROM pg_stat_activity
       WHERE application_name = $1
         AND cardinality(pg_blocking_pids(pid)) > 0`,
            [applicationName]
        );
        const directBlocked = rows.some((r) => Array.isArray(r.blocking_pids) && r.blocking_pids.includes(blockerPid));
        if (directBlocked && rows.length >= minBlocked) {
            return rows;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timeout menunggu ${minBlocked} query race terblokir oleh blocker PID ${blockerPid}.`);
}

describe('Auth Reset Password Integration & Race Conditions', () => {
    let ctx;
    const createdUserIds = [];
    const unconfirmedRaceUsers = new Map();
    const outboxProvider = createMailProvider({
        mailConfig: loadMailConfig({
            APP_ENV: 'dev',
            NODE_ENV: 'test',
            MAIL_PROVIDER: 'outbox',
            FRONTEND_BASE_URL: 'http://localhost:3000',
        }),
    });
    let forceMailFailure = false;
    let mailPauseGate = null;

    const switchableMailProvider = {
        sendPasswordResetEmail: async (payload) => {
            if (mailPauseGate) {
                await mailPauseGate;
            }
            if (forceMailFailure) {
                throw new Error('Simulated Brevo API failure');
            }
            return outboxProvider.sendPasswordResetEmail(payload);
        },
        getOutbox: () => outboxProvider.getOutbox(),
        clearOutbox: () => outboxProvider.clearOutbox(),
    };

    async function createTestUser({
        suffix,
        role = 'SPG',
        password = 'PasswordAwal123!',
        isActive = true,
        mustChangePassword = false,
    }) {
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${TEST_PREFIX}_${suffix}@example.test`;
        const hashed = await hashPassword(password);

        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
         full_name, username, email, password, phone_number, address, role, is_active, must_change_password
       )
       VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Reset No. 4', $5, $6, $7)
       RETURNING id, full_name, username, email, role, is_active, must_change_password, version`,
            [`User ${suffix}`, username, email, hashed, role, isActive, mustChangePassword]
        );

        createdUserIds.push(user.id);
        return { ...user, plainPassword: password };
    }

    async function insertActiveSession(userId, rawToken = generateToken()) {
        const tokenHash = hashToken(rawToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id`,
            [userId, tokenHash, expiresAt]
        );
        return {
            sessionId: session.id,
            rawToken,
            cookieHeader: `${process.env.SESSION_COOKIE_NAME}=${rawToken}`,
        };
    }

    before(async () => {
        const customApp = app.createApp({
            mailProvider: switchableMailProvider,
        });
        ctx = await startTestServer(customApp);
        ctx.app = customApp;
    });

    beforeEach(() => {
        forceMailFailure = false;
        mailPauseGate = null;
        outboxProvider.clearOutbox();
        ctx.app.locals.loginRateLimiter.reset();
        ctx.app.locals.changePasswordRateLimiter.reset();
        ctx.app.locals.forgotPasswordRateLimiter.reset();
        ctx.app.locals.resetPasswordRateLimiter.reset();
        ctx.app.locals.adminPasswordResetRateLimiter.reset();
    });

    after(async () => {
        let unconfirmedError = null;
        try {
            if (ctx?.app?.locals?.flushPendingMailTasks) {
                await ctx.app.locals.flushPendingMailTasks();
            }
            const cleanupIds = createdUserIds.filter((id) => !unconfirmedRaceUsers.has(id));
            if (cleanupIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.audit_logs
           WHERE actor_id = ANY($1::uuid[])
              OR (entity_type = 'USER' AND entity_id = ANY($1::uuid[]))`,
                    [cleanupIds]
                );
                await pool.query('DELETE FROM public.account_tokens WHERE user_id = ANY($1::uuid[])', [cleanupIds]);
                await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [cleanupIds]);
                await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [cleanupIds]);
            }
            if (unconfirmedRaceUsers.size > 0) {
                const details = [...unconfirmedRaceUsers.entries()]
                    .map(([id, err]) => `${id}: ${err.message}`)
                    .join('; ');
                unconfirmedError = new Error(
                    `Cleanup fixture ditahan karena teardown DB race belum terkonfirmasi (${details})`
                );
            }
        } finally {
            try {
                if (ctx) await ctx.close();
            } finally {
                await pool.end();
            }
        }

        if (unconfirmedError) {
            throw unconfirmedError;
        }
    });

    it('POST /forgot-password menegakkan origin (403), JSON Content-Type (415), validasi input (400), anti-enumerasi (200), dan hash SHA-256 TTL 30 menit', async () => {
        const activeUser = await createTestUser({ suffix: 'fp_active', mustChangePassword: true });
        const inactiveUser = await createTestUser({ suffix: 'fp_inactive', isActive: false });

        const badOrigin = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: activeUser.email }),
        });
        assert.equal(badOrigin.status, 403);

        const nonJson = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' },
            body: `email=${activeUser.email}`,
        });
        assert.equal(nonJson.status, 415);

        const invalidEmail = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'bukan-email' }),
        });
        assert.equal(invalidEmail.status, 400);

        const extraField = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: activeUser.email, role: 'SUPERADMIN' }),
        });
        assert.equal(extraField.status, 400);

        const unknownRes = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: `${TEST_PREFIX}_missing@example.test` }),
        });
        assert.equal(unknownRes.status, 200);
        assert.equal(unknownRes.headers.get('cache-control'), 'no-store');
        const unknownBody = await unknownRes.json();

        const inactiveRes = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: inactiveUser.email }),
        });
        assert.equal(inactiveRes.status, 200);
        const inactiveBody = await inactiveRes.json();
        assert.deepEqual(inactiveBody, unknownBody);
        assert.equal(outboxProvider.getOutbox().length, 0);

        const activeRes = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: activeUser.email.toUpperCase() }),
        });
        assert.equal(activeRes.status, 200);
        const activeBody = await activeRes.json();
        assert.deepEqual(activeBody, unknownBody);
        await ctx.app.locals.flushPendingMailTasks();

        const outbox = outboxProvider.getOutbox();
        assert.equal(outbox.length, 1);
        const resetUrl = new URL(outbox[0].resetUrl);
        const rawToken = resetUrl.searchParams.get('token');
        assert.match(rawToken, /^[0-9a-f]{64}$/);

        const { rows: tokens } = await pool.query(
            `SELECT id, purpose, target_email, token, used_at,
              EXTRACT(EPOCH FROM (expires_at - created_at)) AS ttl_seconds
       FROM public.account_tokens
       WHERE user_id = $1`,
            [activeUser.id]
        );
        assert.equal(tokens.length, 1);
        assert.equal(tokens[0].purpose, 'PASSWORD_RESET');
        assert.equal(tokens[0].target_email, activeUser.email.toLowerCase());
        assert.equal(tokens[0].token, hashToken(rawToken));
        assert.notEqual(tokens[0].token, rawToken);
        assert.equal(tokens[0].used_at, null);
        assert.equal(Math.round(Number(tokens[0].ttl_seconds)), 1800);

        const { rows: auditRows } = await pool.query(
            `SELECT action, actor_id, before_data, after_data
       FROM public.audit_logs
       WHERE entity_type = 'USER'
         AND entity_id = $1`,
            [activeUser.id]
        );
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0].action, 'USER_PASSWORD_RESET_REQUESTED');
        assert.equal(auditRows[0].actor_id, null);
        const serializedAudit = JSON.stringify(auditRows[0]);
        assert.equal(serializedAudit.includes(rawToken), false);
        assert.equal(serializedAudit.includes(activeUser.email.toLowerCase()), false);
    });

    it('permintaan kedua menonaktifkan token lama yang sukses terkirim; kegagalan pengiriman email tetap 200, mengompensasi token baru, dan menjaga token lama tetap aktif', async () => {
        const user = await createTestUser({ suffix: 'fp_rotate' });

        const res1 = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: user.email }),
        });
        assert.equal(res1.status, 200);
        await ctx.app.locals.flushPendingMailTasks();
        const token1Raw = new URL(outboxProvider.getOutbox()[0].resetUrl).searchParams.get('token');

        const res2 = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: user.email }),
        });
        assert.equal(res2.status, 200);
        await ctx.app.locals.flushPendingMailTasks();
        const token2Raw = new URL(outboxProvider.getOutbox()[1].resetUrl).searchParams.get('token');
        assert.notEqual(token2Raw, token1Raw);

        const { rows: after2 } = await pool.query(
            `SELECT token, used_at FROM public.account_tokens WHERE user_id = $1 ORDER BY created_at ASC`,
            [user.id]
        );
        assert.equal(after2.length, 2);
        assert.notEqual(after2[0].used_at, null);
        assert.equal(after2[1].used_at, null);

        forceMailFailure = true;
        const res3 = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: user.email }),
        });
        assert.equal(res3.status, 200);
        await ctx.app.locals.flushPendingMailTasks();

        const { rows: after3 } = await pool.query(
            `SELECT token, used_at FROM public.account_tokens WHERE user_id = $1 ORDER BY created_at ASC`,
            [user.id]
        );
        assert.equal(after3.length, 3);
        assert.notEqual(after3[0].used_at, null);
        assert.equal(after3[1].used_at, null);
        assert.notEqual(after3[2].used_at, null);

        const { rows: failAudits } = await pool.query(
            `SELECT action, operation_id, after_data
       FROM public.audit_logs
       WHERE entity_type = 'USER'
         AND entity_id = $1
         AND action IN ('USER_PASSWORD_RESET_REQUESTED', 'USER_PASSWORD_RESET_DELIVERY_FAILED')
       ORDER BY created_at ASC`,
            [user.id]
        );
        const requestedAudits = failAudits.filter((r) => r.action === 'USER_PASSWORD_RESET_REQUESTED');
        const failedOnlyAudits = failAudits.filter((r) => r.action === 'USER_PASSWORD_RESET_DELIVERY_FAILED');
        assert.equal(requestedAudits.length, 3);
        assert.equal(failedOnlyAudits.length, 1);
        assert.equal(failedOnlyAudits[0].after_data.delivery_failed, true);
        assert.equal(failedOnlyAudits[0].operation_id, requestedAudits[2].operation_id);
    });

    it('POST /forgot-password merespons HTTP 200 segera sebelum pengiriman email async selesai (M-2 anti-timing oracle)', async () => {
        const user = await createTestUser({ suffix: 'fp_nonblocking' });
        let releaseGate;
        mailPauseGate = new Promise((resolve) => {
            releaseGate = resolve;
        });

        try {
            const res = await waitWithTimeout(
                fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
                    method: 'POST',
                    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: user.email }),
                }),
                1500,
                'POST /forgot-password non-blocking'
            );
            assert.equal(res.status, 200);
            assert.equal(outboxProvider.getOutbox().length, 0);
        } finally {
            releaseGate();
            mailPauseGate = null;
        }

        await ctx.app.locals.flushPendingMailTasks();
        assert.equal(outboxProvider.getOutbox().length, 1);
    });

    it('POST /reset-password happy path: update password, buka must_change_password, version+1, cabut semua sesi & token lain, hapus cookie, dan blokir replay/password lama', async () => {
        const user = await createTestUser({
            suffix: 'rp_happy',
            role: 'ADMIN',
            mustChangePassword: true,
        });
        const session1 = await insertActiveSession(user.id);
        const session2 = await insertActiveSession(user.id);

        const unusedOtherTokenRaw = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [user.id, user.email.toLowerCase(), hashToken(unusedOtherTokenRaw)]
        );

        const fpRes = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: user.email }),
        });
        assert.equal(fpRes.status, 200);
        await ctx.app.locals.flushPendingMailTasks();
        const activeTokenRaw = new URL(outboxProvider.getOutbox()[0].resetUrl).searchParams.get('token');

        const newPassword = '  PasswordResetBaru789!  ';
        const resetRes = await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'application/json',
                Cookie: session1.cookieHeader,
            },
            body: JSON.stringify({
                token: activeTokenRaw,
                new_password: newPassword,
            }),
        });
        assert.equal(resetRes.status, 200);
        assert.equal(resetRes.headers.get('cache-control'), 'no-store');
        const clearCookie = resetRes.headers.get('set-cookie') || '';
        assert.match(clearCookie, new RegExp(`^${process.env.SESSION_COOKIE_NAME}=;`));

        const { rows: [updatedUser] } = await pool.query(
            `SELECT password, must_change_password, version FROM public.users WHERE id = $1`,
            [user.id]
        );
        assert.equal(updatedUser.must_change_password, false);
        assert.equal(String(updatedUser.version), String(Number(user.version) + 1));
        assert.equal(await verifyPassword(updatedUser.password, newPassword), true);

        const { rows: activeSessions } = await pool.query(
            `SELECT id FROM public.user_sessions WHERE user_id = $1 AND revoked_at IS NULL`,
            [user.id]
        );
        assert.equal(activeSessions.length, 0);

        for (const sess of [session1, session2]) {
            const meRes = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
                headers: { Cookie: sess.cookieHeader },
            });
            assert.equal(meRes.status, 401);
        }

        const { rows: unusedTokens } = await pool.query(
            `SELECT id FROM public.account_tokens WHERE user_id = $1 AND used_at IS NULL`,
            [user.id]
        );
        assert.equal(unusedTokens.length, 0);

        const replayRes = await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                token: activeTokenRaw,
                new_password: 'AnotherPassword999!',
            }),
        });
        assert.equal(replayRes.status, 400);

        const oldLogin = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: user.email, password: user.plainPassword }),
        });
        assert.equal(oldLogin.status, 401);

        const newLogin = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: user.username, password: newPassword }),
        });
        assert.equal(newLogin.status, 200);

        const { rows: auditRows } = await pool.query(
            `SELECT actor_id, before_data, after_data
       FROM public.audit_logs
       WHERE entity_type = 'USER'
         AND entity_id = $1
         AND action = 'USER_PASSWORD_RESET_COMPLETED'`,
            [user.id]
        );
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0].actor_id, user.id);
        assert.equal(auditRows[0].before_data.must_change_password, true);
        assert.equal(auditRows[0].after_data.must_change_password, false);
        assert.equal(auditRows[0].after_data.sessions_revoked, true);
        assert.equal(auditRows[0].after_data.reset_tokens_invalidated, true);
        const auditText = JSON.stringify(auditRows[0]);
        assert.equal(auditText.includes(newPassword), false);
        assert.equal(auditText.includes(activeTokenRaw), false);
        assert.equal(auditText.includes(user.email.toLowerCase()), false);
    });

    it('POST /reset-password menolak 403/415/400 untuk token tidak dikenal, kedaluwarsa, akun nonaktif, dan perubahan email (via API maupun mismatch langsung)', async () => {
        const user = await createTestUser({ suffix: 'rp_reject' });
        const owner = await createTestUser({ suffix: 'rp_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: 'a'.repeat(64), new_password: 'PasswordBaru123!' }),
            })).status,
            403
        );
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' },
                body: 'x',
            })).status,
            415
        );
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: generateToken(), new_password: 'PasswordBaru123!' }),
            })).status,
            400
        );

        const expiredRaw = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at, created_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() - interval '1 minute', now() - interval '31 minutes')`,
            [user.id, user.email.toLowerCase(), hashToken(expiredRaw)]
        );
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: expiredRaw, new_password: 'PasswordBaru123!' }),
            })).status,
            400
        );

        const mismatchRaw = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [user.id, `old_${user.email.toLowerCase()}`, hashToken(mismatchRaw)]
        );
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: mismatchRaw, new_password: 'PasswordBaru123!' }),
            })).status,
            400
        );

        await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: user.email }),
        });
        await ctx.app.locals.flushPendingMailTasks();
        const issuedViaFp = new URL(outboxProvider.getOutbox()[0].resetUrl).searchParams.get('token');

        const patchEmailRes = await fetch(`${ctx.baseUrl}/api/v1/users/${user.id}`, {
            method: 'PATCH',
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'application/json',
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ email: `${TEST_PREFIX}_changed@example.test` }),
        });
        assert.equal(patchEmailRes.status, 200);

        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: issuedViaFp, new_password: 'PasswordBaru123!' }),
            })).status,
            400
        );

        const inactiveUser = await createTestUser({ suffix: 'rp_off', isActive: false });
        const inactiveRaw = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [inactiveUser.id, inactiveUser.email.toLowerCase(), hashToken(inactiveRaw)]
        );
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: inactiveRaw, new_password: 'PasswordBaru123!' }),
            })).status,
            400
        );

        // [M-3] Penonaktifan -> reaktivasi tidak menghidupkan kembali token reset lama
        const reactivateTarget = await createTestUser({ suffix: 'rp_reactivate', role: 'SPG' });
        const preIncidentRaw = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [reactivateTarget.id, reactivateTarget.email.toLowerCase(), hashToken(preIncidentRaw)]
        );
        const deactRes = await fetch(`${ctx.baseUrl}/api/v1/users/${reactivateTarget.id}`, {
            method: 'PATCH',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({ is_active: false }),
        });
        assert.equal(deactRes.status, 200);
        const reactRes = await fetch(`${ctx.baseUrl}/api/v1/users/${reactivateTarget.id}`, {
            method: 'PATCH',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({ is_active: true }),
        });
        assert.equal(reactRes.status, 200);
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: preIncidentRaw, new_password: 'PasswordBaru123!' }),
            })).status,
            400
        );

        // [M-3] Perubahan role tanpa ubah email meng-invalidate token reset lama
        const roleChangeRaw = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [reactivateTarget.id, reactivateTarget.email.toLowerCase(), hashToken(roleChangeRaw)]
        );
        const rolePatchRes = await fetch(`${ctx.baseUrl}/api/v1/users/${reactivateTarget.id}`, {
            method: 'PATCH',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: ownerSession.cookieHeader },
            body: JSON.stringify({ role: 'ADMIN' }),
        });
        assert.equal(rolePatchRes.status, 200);
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: roleChangeRaw, new_password: 'PasswordBaru123!' }),
            })).status,
            400
        );
    });

    it('menegakkan dual rate limiter 429 + Retry-After pada /forgot-password dan /reset-password', async () => {

        for (let i = 0; i < 5; i += 1) {
            const res = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: `${TEST_PREFIX}_rl@example.test` }),
            });
            assert.equal(res.status, 200);
        }
        const fpLimited = await fetch(`${ctx.baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: `${TEST_PREFIX}_rl@example.test` }),
        });
        assert.equal(fpLimited.status, 429);
        assert.ok(Number(fpLimited.headers.get('retry-after')) >= 1);

        const testToken = 'c'.repeat(64);
        for (let i = 0; i < 5; i += 1) {
            const res = await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: testToken, new_password: 'PasswordBaru123!' }),
            });
            assert.equal(res.status, 400);
        }
        const rpLimited = await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: testToken, new_password: 'PasswordBaru123!' }),
        });
        assert.equal(rpLimited.status, 429);
        assert.ok(Number(rpLimited.headers.get('retry-after')) >= 1);
    });

    it('race PG nyata: double consume token reset yang sama hanya meloloskan tepat 1x (200 vs 400) tanpa deadlock', async () => {
        const user = await createTestUser({ suffix: 'race_double', mustChangePassword: true });
        const rawToken = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [user.id, user.email.toLowerCase(), hashToken(rawToken)]
        );

        const raceAppName = `${TEST_PREFIX}_race_double`;
        const racePool = createRacePool(raceAppName);
        const raceApp = app.createApp({ db: { query: (t, p) => racePool.query(t, p), pool: racePool }, mailProvider: switchableMailProvider });
        await raceApp.init();
        const raceServer = http.createServer(raceApp);
        await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
        const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

        const abortController = new AbortController();
        const requests = [];
        let blockerClient = null;

        try {
            blockerClient = await connectWithTimeout(pool, 5000, 'blockerClient double reset');
            await blockerClient.query('BEGIN');
            await blockerClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [user.id]);
            const { rows: [pidRow] } = await blockerClient.query('SELECT pg_backend_pid() AS pid');

            const req1 = fetch(`${raceBaseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: rawToken, new_password: 'RacePasswordSatu1!' }),
                signal: raceSignal(abortController),
            });
            const req2 = fetch(`${raceBaseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: rawToken, new_password: 'RacePasswordDua2!' }),
                signal: raceSignal(abortController),
            });
            requests.push(req1, req2);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 2 });

            await blockerClient.query('COMMIT');
            blockerClient.release();
            blockerClient = null;

            const [res1, res2] = await waitWithTimeout(Promise.all([req1, req2]), 5000, 'hasil double reset');
            const statuses = [res1.status, res2.status].sort((a, b) => a - b);
            assert.deepEqual(statuses, [200, 400]);

            const { rows: [finalUser] } = await pool.query(
                `SELECT version, must_change_password FROM public.users WHERE id = $1`,
                [user.id]
            );
            assert.equal(String(finalUser.version), String(Number(user.version) + 1));
            assert.equal(finalUser.must_change_password, false);

            const { rows: auditRows } = await pool.query(
                `SELECT id FROM public.audit_logs
         WHERE entity_type = 'USER' AND entity_id = $1 AND action = 'USER_PASSWORD_RESET_COMPLETED'`,
                [user.id]
            );
            assert.equal(auditRows.length, 1);
        } finally {
            if (blockerClient) {
                await blockerClient.query('ROLLBACK').catch(() => {});
                blockerClient.release();
            }
            await teardownRaceTest({
                requests,
                abortController,
                racePool,
                raceAppName,
                raceServer,
                userIds: [user.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('race PG nyata: POST /reset-password vs PATCH /users/:id (ubah email) bebas deadlock 40P01 dan target_email mismatch menolak reset', async () => {
        const owner = await createTestUser({ suffix: 'race_email_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const target = await createTestUser({ suffix: 'race_email_target', role: 'SPG' });
        const rawToken = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [target.id, target.email.toLowerCase(), hashToken(rawToken)]
        );

        const raceAppName = `${TEST_PREFIX}_race_email`;
        const racePool = createRacePool(raceAppName);
        const raceApp = app.createApp({ db: { query: (t, p) => racePool.query(t, p), pool: racePool }, mailProvider: switchableMailProvider });
        await raceApp.init();
        const raceServer = http.createServer(raceApp);
        await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
        const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

        const abortController = new AbortController();
        const requests = [];
        let blockerClient = null;

        try {
            blockerClient = await connectWithTimeout(pool, 5000, 'blockerClient email race');
            await blockerClient.query('BEGIN');
            await blockerClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [target.id]);
            const { rows: [pidRow] } = await blockerClient.query('SELECT pg_backend_pid() AS pid');

            const patchReq = fetch(`${raceBaseUrl}/api/v1/users/${target.id}`, {
                method: 'PATCH',
                headers: {
                    Origin: ORIGIN,
                    'Content-Type': 'application/json',
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ email: `${TEST_PREFIX}_new_race@example.test` }),
                signal: raceSignal(abortController),
            });
            requests.push(patchReq);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 1 });

            const resetReq = fetch(`${raceBaseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: rawToken, new_password: 'NewPasswordEmailRace1!' }),
                signal: raceSignal(abortController),
            });
            requests.push(resetReq);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 2 });

            await blockerClient.query('COMMIT');
            blockerClient.release();
            blockerClient = null;

            const [patchRes, resetRes] = await waitWithTimeout(Promise.all([patchReq, resetReq]), 5000, 'hasil race email');
            assert.equal(patchRes.status, 200);
            assert.equal(resetRes.status, 400);

            const { rows: [finalUser] } = await pool.query(
                `SELECT email, password FROM public.users WHERE id = $1`,
                [target.id]
            );
            assert.equal(finalUser.email, `${TEST_PREFIX}_new_race@example.test`);
            assert.equal(await verifyPassword(finalUser.password, target.plainPassword), true);
        } finally {
            if (blockerClient) {
                await blockerClient.query('ROLLBACK').catch(() => {});
                blockerClient.release();
            }
            await teardownRaceTest({
                requests,
                abortController,
                racePool,
                raceAppName,
                raceServer,
                userIds: [owner.id, target.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('race PG nyata: POST /reset-password vs POST /auth/login (password lama) bebas deadlock dan tidak menyisakan sesi aktif', async () => {
        const user = await createTestUser({ suffix: 'race_login' });
        const rawToken = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [user.id, user.email.toLowerCase(), hashToken(rawToken)]
        );

        const raceAppName = `${TEST_PREFIX}_race_login`;
        const racePool = createRacePool(raceAppName);
        const abortController = new AbortController();
        const requests = [];
        let raceServer = null;

        let resetPid = null;
        let loginPid = null;
        let forShareStarted = false;
        let loginSettledEarly = false;
        let loginEarlyStatus = null;

        let markResetLocked;
        const resetLockedPromise = new Promise((resolve) => {
            markResetLocked = resolve;
        });
        let releaseResetTx = () => {};
        const resetGatePromise = new Promise((resolve) => {
            releaseResetTx = resolve;
        });

        const raceDb = {
            query: (sql, params) => racePool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await connectWithTimeout(racePool, 5000, 'koneksi race DB login');
                    let backendPid;
                    try {
                        const { rows: [p] } = await waitWithTimeout(
                            realClient.query('SELECT pg_backend_pid() AS pid'),
                            2000,
                            'pg_backend_pid race login'
                        );
                        backendPid = p.pid;
                    } catch (err) {
                        realClient.release(err);
                        throw err;
                    }

                    return {
                        query: async (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                resetPid = backendPid;
                                const result = await realClient.query(sql, params);
                                markResetLocked();
                                await resetGatePromise;
                                return result;
                            }
                            if (typeof sql === 'string' && sql.includes('FOR SHARE')) {
                                loginPid = backendPid;
                                forShareStarted = true;
                            }
                            return realClient.query(sql, params);
                        },
                        release: (err) => realClient.release(err),
                    };
                },
            },
        };

        try {
            const raceApp = app.createApp({ db: raceDb, mailProvider: switchableMailProvider });
            await raceApp.init();
            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
            const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

            const resetReq = fetch(`${raceBaseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: rawToken, new_password: 'RaceNewPasswordLogin1!' }),
                signal: raceSignal(abortController),
            });
            requests.push(resetReq);

            await waitWithTimeout(
                Promise.race([
                    resetLockedPromise,
                    resetReq.then((r) => {
                        throw new Error(`reset-password selesai lebih awal dengan status ${r.status}`);
                    }),
                ]),
                5000,
                'reset-password mencapai FOR UPDATE'
            );

            const loginReq = fetch(`${raceBaseUrl}/api/v1/auth/login`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
                signal: raceSignal(abortController),
            });
            loginReq.then((r) => {
                loginSettledEarly = true;
                loginEarlyStatus = r.status;
            }).catch(() => {
                loginSettledEarly = true;
            });
            requests.push(loginReq);

            let blockedByReset = false;
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline) {
                if (loginSettledEarly) {
                    throw new Error(`login selesai lebih awal sebelum terblokir lock (status=${loginEarlyStatus})`);
                }
                if (resetPid !== null && loginPid !== null && forShareStarted) {
                    const remainingMs = Math.max(100, deadline - Date.now());
                    const { rows } = await waitWithTimeout(
                        pool.query(
                            `SELECT pid
               FROM pg_stat_activity
               WHERE pid = $1::int
                 AND $2::int = ANY(pg_blocking_pids(pid))
                 AND query ILIKE '%FOR SHARE%'`,
                            [loginPid, resetPid]
                        ),
                        remainingMs,
                        'polling pg_stat_activity login FOR SHARE'
                    );
                    if (rows.length > 0) {
                        blockedByReset = true;
                        break;
                    }
                }
                await new Promise((r) => setTimeout(r, 15));
            }
            assert.equal(blockedByReset, true, 'Koneksi login harus menunggu row lock FOR UPDATE milik reset-password');

            releaseResetTx();

            const [resetRes, loginRes] = await waitWithTimeout(Promise.all([resetReq, loginReq]), 5000, 'hasil race login');
            assert.equal(resetRes.status, 200);
            assert.equal(loginRes.status, 401);

            const { rows: activeSessions } = await pool.query(
                `SELECT id FROM public.user_sessions WHERE user_id = $1 AND revoked_at IS NULL`,
                [user.id]
            );
            assert.equal(activeSessions.length, 0);
        } finally {
            releaseResetTx();
            await teardownRaceTest({
                requests,
                abortController,
                racePool,
                raceAppName,
                raceServer,
                userIds: [user.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('race PG nyata (L-5): POST /reset-password vs POST /auth/change-password bebas deadlock dan hanya 1 mutasi menang', async () => {
        const user = await createTestUser({ suffix: 'race_cp' });
        const userSession = await insertActiveSession(user.id);
        const rawToken = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [user.id, user.email.toLowerCase(), hashToken(rawToken)]
        );

        const raceAppName = `${TEST_PREFIX}_race_cp`;
        const racePool = createRacePool(raceAppName);
        const raceApp = app.createApp({ db: { query: (t, p) => racePool.query(t, p), pool: racePool }, mailProvider: switchableMailProvider });
        await raceApp.init();
        const raceServer = http.createServer(raceApp);
        await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
        const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

        const abortController = new AbortController();
        const requests = [];
        let blockerClient = null;

        try {
            blockerClient = await connectWithTimeout(pool, 5000, 'blockerClient cp race');
            await blockerClient.query('BEGIN');
            await blockerClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [user.id]);
            const { rows: [pidRow] } = await blockerClient.query('SELECT pg_backend_pid() AS pid');

            const cpNewPassword = 'ChangePassMenang123!';
            const cpReq = fetch(`${raceBaseUrl}/api/v1/auth/change-password`, {
                method: 'POST',
                headers: {
                    Origin: ORIGIN,
                    'Content-Type': 'application/json',
                    Cookie: userSession.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: user.plainPassword,
                    new_password: cpNewPassword,
                }),
                signal: raceSignal(abortController),
            });
            requests.push(cpReq);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 1 });

            const resetReq = fetch(`${raceBaseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    token: rawToken,
                    new_password: 'ResetPassKalah123!',
                }),
                signal: raceSignal(abortController),
            });
            requests.push(resetReq);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 2 });

            await blockerClient.query('COMMIT');
            blockerClient.release();
            blockerClient = null;

            const [cpRes, resetRes] = await waitWithTimeout(Promise.all([cpReq, resetReq]), 5000, 'hasil race cp');
            assert.equal(cpRes.status, 200);
            assert.equal(resetRes.status, 400);

            const { rows: [finalUser] } = await pool.query(
                `SELECT password, version FROM public.users WHERE id = $1`,
                [user.id]
            );
            assert.equal(String(finalUser.version), String(Number(user.version) + 1));
            assert.equal(await verifyPassword(finalUser.password, cpNewPassword), true);
        } finally {
            if (blockerClient) {
                await blockerClient.query('ROLLBACK').catch(() => {});
                blockerClient.release();
            }
            await teardownRaceTest({
                requests,
                abortController,
                racePool,
                raceAppName,
                raceServer,
                userIds: [user.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('race PG nyata (L-5): POST /reset-password vs PATCH /users/me (ubah email sendiri) bebas deadlock dan target_email mismatch menolak reset', async () => {
        const user = await createTestUser({ suffix: 'race_me' });
        const userSession = await insertActiveSession(user.id);
        const rawToken = generateToken();
        await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')`,
            [user.id, user.email.toLowerCase(), hashToken(rawToken)]
        );

        const raceAppName = `${TEST_PREFIX}_race_me`;
        const racePool = createRacePool(raceAppName);
        const raceApp = app.createApp({ db: { query: (t, p) => racePool.query(t, p), pool: racePool }, mailProvider: switchableMailProvider });
        await raceApp.init();
        const raceServer = http.createServer(raceApp);
        await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
        const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

        const abortController = new AbortController();
        const requests = [];
        let blockerClient = null;

        try {
            blockerClient = await connectWithTimeout(pool, 5000, 'blockerClient me race');
            await blockerClient.query('BEGIN');
            await blockerClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [user.id]);
            const { rows: [pidRow] } = await blockerClient.query('SELECT pg_backend_pid() AS pid');

            const nextEmail = `${TEST_PREFIX}_me_updated@example.test`;
            const meReq = fetch(`${raceBaseUrl}/api/v1/users/me`, {
                method: 'PATCH',
                headers: {
                    Origin: ORIGIN,
                    'Content-Type': 'application/json',
                    Cookie: userSession.cookieHeader,
                },
                body: JSON.stringify({ email: nextEmail }),
                signal: raceSignal(abortController),
            });
            requests.push(meReq);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 1 });

            const resetReq = fetch(`${raceBaseUrl}/api/v1/auth/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: rawToken, new_password: 'ResetAfterSelfEmail1!' }),
                signal: raceSignal(abortController),
            });
            requests.push(resetReq);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 2 });

            await blockerClient.query('COMMIT');
            blockerClient.release();
            blockerClient = null;

            const [meRes, resetRes] = await waitWithTimeout(Promise.all([meReq, resetReq]), 5000, 'hasil race me');
            assert.equal(meRes.status, 200);
            assert.equal(resetRes.status, 400);

            const { rows: [finalUser] } = await pool.query(
                `SELECT email, password FROM public.users WHERE id = $1`,
                [user.id]
            );
            assert.equal(finalUser.email, nextEmail);
            assert.equal(await verifyPassword(finalUser.password, user.plainPassword), true);
        } finally {
            if (blockerClient) {
                await blockerClient.query('ROLLBACK').catch(() => {});
                blockerClient.release();
            }
            await teardownRaceTest({
                requests,
                abortController,
                racePool,
                raceAppName,
                raceServer,
                userIds: [user.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('race PG nyata (M-1 & L-5): concurrent POST /forgot-password menjaga urutan mikrodetik monotonik dan tepat 1 token terbaru aktif', async () => {
        const user = await createTestUser({ suffix: 'race_fp_conc' });
        const raceAppName = `${TEST_PREFIX}_race_fp`;
        const racePool = createRacePool(raceAppName);
        const raceApp = app.createApp({ db: { query: (t, p) => racePool.query(t, p), pool: racePool }, mailProvider: switchableMailProvider });
        await raceApp.init();
        const raceServer = http.createServer(raceApp);
        await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
        const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

        const abortController = new AbortController();
        const requests = [];
        let blockerClient = null;

        try {
            blockerClient = await connectWithTimeout(pool, 5000, 'blockerClient fp race');
            await blockerClient.query('BEGIN');
            await blockerClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [user.id]);
            const { rows: [pidRow] } = await blockerClient.query('SELECT pg_backend_pid() AS pid');

            const fp1 = fetch(`${raceBaseUrl}/api/v1/auth/forgot-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: user.email }),
                signal: raceSignal(abortController),
            });
            const fp2 = fetch(`${raceBaseUrl}/api/v1/auth/forgot-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: user.email }),
                signal: raceSignal(abortController),
            });
            requests.push(fp1, fp2);

            await waitForBlockedBackend(pidRow.pid, raceAppName, { minBlocked: 2 });

            await blockerClient.query('COMMIT');
            blockerClient.release();
            blockerClient = null;

            const [res1, res2] = await waitWithTimeout(Promise.all([fp1, fp2]), 5000, 'hasil concurrent forgot-password');
            assert.equal(res1.status, 200);
            assert.equal(res2.status, 200);

            await raceApp.locals.flushPendingMailTasks();

            const { rows: tokenRows } = await pool.query(
                `SELECT id, used_at, created_at
         FROM public.account_tokens
         WHERE user_id = $1
         ORDER BY created_at ASC`,
                [user.id]
            );
            assert.equal(tokenRows.length, 2);
            const { rows: [mono] } = await pool.query(
                `SELECT (t2.created_at > t1.created_at) AS strictly_increasing
         FROM public.account_tokens t1
         JOIN public.account_tokens t2 ON t1.id = $1 AND t2.id = $2`,
                [tokenRows[0].id, tokenRows[1].id]
            );
            assert.equal(mono.strictly_increasing, true);
            assert.notEqual(tokenRows[0].used_at, null);
            assert.equal(tokenRows[1].used_at, null);
        } finally {
            if (blockerClient) {
                await blockerClient.query('ROLLBACK').catch(() => {});
                blockerClient.release();
            }
            if (raceApp?.locals?.flushPendingMailTasks) {
                await raceApp.locals.flushPendingMailTasks().catch(() => {});
            }
            await teardownRaceTest({
                requests,
                abortController,
                racePool,
                raceAppName,
                raceServer,
                userIds: [user.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('POST /api/v1/users/:id/reset-password (SUPERADMIN): RBAC 401/403, 404/400, audit log, email /reset-kata-sandi end-to-end, & rate limit 429', async () => {
        const owner = await createTestUser({ suffix: 'adm_rp_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'adm_rp_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'adm_rp_spg', role: 'SPG', mustChangePassword: true });
        const inactive = await createTestUser({ suffix: 'adm_rp_inactive', role: 'SPG', isActive: false });
        const rateTarget = await createTestUser({ suffix: 'adm_rp_rl', role: 'SPG' });

        const ownerSession = await insertActiveSession(owner.id);
        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);

        // Unauth -> 401
        const unauthRes = await fetch(`${ctx.baseUrl}/api/v1/users/${spg.id}/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN },
        });
        assert.equal(unauthRes.status, 401);

        // ADMIN -> 403, SPG -> 403
        const adminRes = await fetch(`${ctx.baseUrl}/api/v1/users/${spg.id}/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminRes.status, 403);

        const spgRes = await fetch(`${ctx.baseUrl}/api/v1/users/${spg.id}/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgRes.status, 403);

        // Unknown UUID -> 404
        const missingRes = await fetch(
            `${ctx.baseUrl}/api/v1/users/00000000-0000-4000-8000-000000000999/reset-password`,
            {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            }
        );
        assert.equal(missingRes.status, 404);

        // Inactive user -> 400
        const inactiveRes = await fetch(`${ctx.baseUrl}/api/v1/users/${inactive.id}/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
        });
        assert.equal(inactiveRes.status, 400);

        // Happy path (bodyless POST) -> 200, no token leaked, outbox uses /reset-kata-sandi?token=..., reset completes end-to-end
        const okRes = await fetch(`${ctx.baseUrl}/api/v1/users/${spg.id}/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
        });
        assert.equal(okRes.status, 200);
        assert.equal(okRes.headers.get('cache-control'), 'no-store');
        const okBody = await okRes.json();
        assert.equal(okBody.data.user_id, spg.id);
        assert.ok(okBody.data.expires_at);
        assert.equal('token' in okBody.data, false);
        assert.equal('reset_url' in okBody.data, false);

        await ctx.app.locals.flushPendingMailTasks();

        const outbox = outboxProvider.getOutbox();
        assert.equal(outbox.length, 1);
        const resetUrl = new URL(outbox[0].resetUrl);
        assert.equal(resetUrl.pathname, '/reset-kata-sandi');
        const rawResetToken = resetUrl.searchParams.get('token');
        assert.match(rawResetToken, /^[0-9a-f]{64}$/);

        const { rows: auditRows } = await pool.query(
            `SELECT actor_id, action, entity_type, entity_id, after_data
             FROM public.audit_logs
             WHERE actor_id = $1 AND entity_id = $2 AND action = 'USER_PASSWORD_RESET_TRIGGERED_BY_ADMIN'`,
            [owner.id, spg.id]
        );
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0].entity_type, 'USER');
        assert.equal(auditRows[0].after_data.target_role, 'SPG');

        // Complete reset via /api/v1/auth/reset-password
        const completeRes = await fetch(`${ctx.baseUrl}/api/v1/auth/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: rawResetToken, new_password: 'ResetByOwner123!' }),
        });
        assert.equal(completeRes.status, 200);

        const loginNewRes = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: spg.username, password: 'ResetByOwner123!' }),
        });
        assert.equal(loginNewRes.status, 200);

        // Rate limit 429 on 6th call for rateTarget
        for (let i = 0; i < 5; i += 1) {
            const rlPass = await fetch(`${ctx.baseUrl}/api/v1/users/${rateTarget.id}/reset-password`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            });
            assert.equal(rlPass.status, 200);
        }
        const rlBlocked = await fetch(`${ctx.baseUrl}/api/v1/users/${rateTarget.id}/reset-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
        });
        assert.equal(rlBlocked.status, 429);
        assert.ok(Number(rlBlocked.headers.get('retry-after')) >= 1);
        await ctx.app.locals.flushPendingMailTasks();
    });
});
