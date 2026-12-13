const { randomUUID } = require('node:crypto');
const defaultDb = require('../config/db');
const defaultPasswordUtil = require('../utils/password.util');
const defaultTokenUtil = require('../utils/token.util');
const { createAuditService } = require('./audit.service');
const { createMailProvider } = require('./mailProvider.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { isValidUuid, normalizeUuid } = require('../utils/query.util');
const { defaultLogger, extractSafeErrorCode } = require('../utils/logger.util');

const GENERIC_LOGIN_ERROR = 'Username/email atau password salah.';
const GENERIC_INVALID_RESET_TOKEN_ERROR = 'Token reset password tidak valid atau telah kedaluwarsa.';
const TOKEN_HEX_REGEX = /^[0-9a-f]{64}$/;
const DEFAULT_MAIL_ERROR_LOGGER = (err) => {
    const safeCode = extractSafeErrorCode(err);
    defaultLogger.error('auth.password_reset_mail_failed', {
        error_name: err?.name || 'Error',
        ...(safeCode ? { error_code: safeCode } : {}),
    });
};

function formatSafeUser(row) {
    return {
        id: row.id,
        full_name: row.full_name,
        username: row.username,
        email: row.email,
        role: row.role,
        must_change_password: row.must_change_password,
    };
}

function createAuthService({
    authConfig,
    db = defaultDb,
    passwordUtil = defaultPasswordUtil,
    tokenUtil = defaultTokenUtil,
    auditService = createAuditService({ db }),
    mailProvider = null,
    onMailError = DEFAULT_MAIL_ERROR_LOGGER,
}) {
    let dummyHashPromise = null;
    const pendingMailTasks = new Set();

    function trackMailTask(promise) {
        const safeTask = Promise.resolve(promise)
            .catch((taskErr) => {
                const safeCode = extractSafeErrorCode(taskErr);
                defaultLogger.warn('auth.password_reset_task_failed', {
                    error_name: taskErr?.name || 'Error',
                    ...(safeCode ? { error_code: safeCode } : {}),
                });
            })
            .finally(() => {
                pendingMailTasks.delete(safeTask);
            });
        pendingMailTasks.add(safeTask);
        return safeTask;
    }

    async function flushPendingMailTasks() {
        while (pendingMailTasks.size > 0) {
            await Promise.allSettled([...pendingMailTasks]);
        }
    }

    function getDummyHash() {
        if (!dummyHashPromise) {
            dummyHashPromise = passwordUtil
                .hashPassword('ak_bakery_dummy_timing_guard')
                .catch((error) => {
                    dummyHashPromise = null;
                    throw error;
                });
        }
        return dummyHashPromise;
    }

    async function init() {
        await getDummyHash();
    }

    async function login({ identifier, password }) {
        const normalized = identifier.trim().toLowerCase();
        const isEmail = normalized.includes('@');

        const lookupSql = isEmail
            ? `SELECT id, full_name, username, email, password, role, is_active, must_change_password, version
         FROM public.users
         WHERE lower(email) = lower($1)`
            : `SELECT id, full_name, username, email, password, role, is_active, must_change_password, version
         FROM public.users
         WHERE lower(username) = lower($1)`;

        const { rows } = await db.query(lookupSql, [normalized]);
        const user = rows[0] || null;

        if (!user) {
            const dummyHash = await getDummyHash();
            await passwordUtil.verifyPassword(dummyHash, password);
            throw new AppError(GENERIC_LOGIN_ERROR, 401);
        }

        const passwordValid = await passwordUtil.verifyPassword(user.password, password);
        if (!passwordValid) {
            throw new AppError(GENERIC_LOGIN_ERROR, 401);
        }

        if (!user.is_active) {
            throw new AppError('Akun tidak aktif.', 403);
        }

        const rawToken = tokenUtil.generateToken();
        const tokenHash = tokenUtil.hashToken(rawToken);
        const expiresAt = new Date(Date.now() + authConfig.sessionTtlMs);

        const client = await db.pool.connect();
        let inTransaction = false;
        let rollbackError;

        try {
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows: lockedRows } = await client.query(
                `SELECT is_active, version
         FROM public.users
         WHERE id = $1
         FOR SHARE`,
                [user.id]
            );

            const lockedUser = lockedRows[0];
            if (
                !lockedUser ||
                !lockedUser.is_active ||
                String(lockedUser.version) !== String(user.version)
            ) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError(GENERIC_LOGIN_ERROR, 401);
            }

            const insertResult = await client.query(
                `INSERT INTO public.user_sessions (user_id, token, expires_at)
         VALUES ($1, $2::text, $3::timestamptz)
         RETURNING id, expires_at`,
                [user.id, tokenHash, expiresAt]
            );

            await client.query('COMMIT');
            inTransaction = false;

            return {
                rawToken,
                expiresAt: insertResult.rows[0].expires_at,
                user: formatSafeUser(user),
            };
        } catch (error) {
            if (inTransaction) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw error;
        } finally {
            client.release(rollbackError);
        }
    }

    async function getSessionContext(rawToken) {
        if (typeof rawToken !== 'string' || !TOKEN_HEX_REGEX.test(rawToken)) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        const tokenHash = tokenUtil.hashToken(rawToken);

        const { rows } = await db.query(
            `SELECT
         s.id AS session_id,
         s.expires_at,
         s.revoked_at,
         u.id,
         u.full_name,
         u.username,
         u.email,
         u.role,
         u.is_active,
         u.must_change_password
       FROM public.user_sessions s
       JOIN public.users u ON u.id = s.user_id
       WHERE s.token = $1`,
            [tokenHash]
        );

        const row = rows[0];
        if (!row || row.revoked_at !== null || new Date(row.expires_at) <= new Date() || !row.is_active) {
            throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
        }

        await db.query(
            `UPDATE public.user_sessions
       SET last_seen_at = now()
       WHERE id = $1
         AND (last_seen_at IS NULL OR last_seen_at < now() - interval '5 minutes')`,
            [row.session_id]
        );

        return {
            sessionId: row.session_id,
            user: formatSafeUser(row),
        };
    }

    async function logout(rawToken) {
        if (typeof rawToken !== 'string' || !TOKEN_HEX_REGEX.test(rawToken)) {
            return;
        }

        const tokenHash = tokenUtil.hashToken(rawToken);
        await db.query(
            `UPDATE public.user_sessions
       SET revoked_at = now()
       WHERE token = $1
         AND revoked_at IS NULL`,
            [tokenHash]
        );
    }

    async function changePassword({ userId, sessionId, currentPassword, newPassword }) {
        if (!userId || !sessionId) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        if (
            typeof currentPassword !== 'string' ||
            currentPassword.length === 0 ||
            typeof newPassword !== 'string' ||
            newPassword.length === 0
        ) {
            throw new AppError('Data password tidak valid.', 400);
        }

        if (Buffer.from(newPassword, 'utf8').equals(Buffer.from(currentPassword, 'utf8'))) {
            throw new AppError('Password baru harus berbeda dari password saat ini.', 400);
        }

        const { rows } = await db.query(
            `SELECT id, password, is_active, version
       FROM public.users
       WHERE id = $1`,
            [userId]
        );
        const user = rows[0] || null;

        if (!user || !user.is_active) {
            throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
        }

        const passwordValid = await passwordUtil.verifyPassword(user.password, currentPassword);
        if (!passwordValid) {
            throw new AppError('Password saat ini salah.', 400);
        }

        const newPasswordHash = await passwordUtil.hashPassword(newPassword);
        const rawToken = tokenUtil.generateToken();
        const tokenHash = tokenUtil.hashToken(rawToken);
        const expiresAt = new Date(Date.now() + authConfig.sessionTtlMs);

        const client = await db.pool.connect();
        let inTransaction = false;
        let rollbackError;

        try {
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows: lockedRows } = await client.query(
                `SELECT id, is_active, must_change_password, version
         FROM public.users
         WHERE id = $1
         FOR UPDATE`,
                [userId]
            );

            const lockedUser = lockedRows[0];
            if (
                !lockedUser ||
                !lockedUser.is_active ||
                String(lockedUser.version) !== String(user.version)
            ) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau status akun berubah. Silakan login ulang.', 401);
            }

            const { rows: sessionRows } = await client.query(
                `SELECT id, revoked_at
         FROM public.user_sessions
         WHERE id = $1
           AND user_id = $2
         FOR UPDATE`,
                [sessionId, userId]
            );

            const lockedSession = sessionRows[0];
            if (!lockedSession || lockedSession.revoked_at !== null) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            const { rows: [timeCheck] } = await client.query(
                `SELECT (expires_at > clock_timestamp()) AS is_unexpired
         FROM public.user_sessions
         WHERE id = $1
           AND user_id = $2
           AND revoked_at IS NULL`,
                [sessionId, userId]
            );

            if (!timeCheck || !timeCheck.is_unexpired) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            const { rows: [updatedUser] } = await client.query(
                `UPDATE public.users
         SET password = $1,
             must_change_password = false,
             version = version + 1,
             updated_at = now()
         WHERE id = $2
         RETURNING id, full_name, username, email, role, must_change_password`,
                [newPasswordHash, userId]
            );

            await client.query(
                `UPDATE public.user_sessions
         SET revoked_at = now()
         WHERE user_id = $1
           AND revoked_at IS NULL`,
                [userId]
            );

            await client.query(
                `UPDATE public.account_tokens
         SET used_at = now()
         WHERE user_id = $1
           AND purpose = 'PASSWORD_RESET'
           AND used_at IS NULL`,
                [userId]
            );

            const insertResult = await client.query(
                `INSERT INTO public.user_sessions (user_id, token, expires_at)
         VALUES ($1, $2::text, $3::timestamptz)
         RETURNING id, expires_at`,
                [userId, tokenHash, expiresAt]
            );

            await auditService.recordAuditLog(client, {
                actorId: userId,
                action: 'USER_PASSWORD_CHANGED',
                entityType: 'USER',
                entityId: userId,
                beforeData: {
                    must_change_password: lockedUser.must_change_password,
                    version: Number(lockedUser.version),
                },
                afterData: {
                    must_change_password: false,
                    version: Number(lockedUser.version) + 1,
                    sessions_rotated: true,
                    reset_tokens_invalidated: true,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return {
                rawToken,
                expiresAt: insertResult.rows[0].expires_at,
                user: formatSafeUser(updatedUser),
            };
        } catch (error) {
            if (inTransaction) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw error;
        } finally {
            client.release(rollbackError);
        }
    }

    async function dispatchPasswordResetMail({
        userId,
        toEmail,
        toName,
        tokenId,
        rawToken,
        expiresAt,
        ttlMinutes,
        operationId,
        auditActorId = null,
    }) {
        await new Promise((resolve) => setImmediate(resolve));

        let mailSucceeded = false;

        try {
            const provider = mailProvider || createMailProvider();
            await provider.sendPasswordResetEmail({
                toEmail,
                toName,
                rawToken,
                expiresAt,
                ttlMinutes,
            });
            mailSucceeded = true;
        } catch {
            if (typeof onMailError === 'function') {
                try {
                    onMailError();
                } catch {
                    // ignore logger error
                }
            }
        }

        if (mailSucceeded) {
            try {
                const client2 = await db.pool.connect();
                let inTx2 = false;
                let rollbackErr2;

                try {
                    await client2.query('BEGIN ISOLATION LEVEL READ COMMITTED');
                    inTx2 = true;

                    await client2.query(
                        `SELECT id
             FROM public.users
             WHERE id = $1
             FOR UPDATE`,
                        [userId]
                    );

                    await client2.query(
                        `UPDATE public.account_tokens AS older
             SET used_at = now()
             FROM public.account_tokens AS current_tok
             WHERE current_tok.id = $2
               AND current_tok.user_id = $1
               AND current_tok.used_at IS NULL
               AND older.user_id = $1
               AND older.purpose = 'PASSWORD_RESET'
               AND older.used_at IS NULL
               AND older.id <> current_tok.id
               AND older.created_at < current_tok.created_at`,
                        [userId, tokenId]
                    );

                    await client2.query('COMMIT');
                    inTx2 = false;
                } catch (error) {
                    if (inTx2) {
                        await client2.query('ROLLBACK').catch((failure) => {
                            rollbackErr2 = failure;
                        });
                    }
                    throw error;
                } finally {
                    client2.release(rollbackErr2);
                }
            } catch (cleanupErr) {
                const safeCode = extractSafeErrorCode(cleanupErr);
                defaultLogger.warn('auth.password_reset_cleanup_failed', {
                    error_name: cleanupErr?.name || 'Error',
                    ...(safeCode ? { error_code: safeCode } : {}),
                });
            }
            return;
        }

        try {
            const client2 = await db.pool.connect();
            let inTx2 = false;
            let rollbackErr2;

            try {
                await client2.query('BEGIN ISOLATION LEVEL READ COMMITTED');
                inTx2 = true;

                await client2.query(
                    `SELECT id
           FROM public.users
           WHERE id = $1
           FOR UPDATE`,
                    [userId]
                );

                await client2.query(
                    `UPDATE public.account_tokens
           SET used_at = now()
           WHERE id = $1
             AND user_id = $2
             AND used_at IS NULL`,
                    [tokenId, userId]
                );

                await auditService.recordAuditLog(client2, {
                    actorId: auditActorId,
                    action: 'USER_PASSWORD_RESET_DELIVERY_FAILED',
                    entityType: 'USER',
                    entityId: userId,
                    operationId,
                    afterData: {
                        purpose: 'PASSWORD_RESET',
                        delivery_failed: true,
                    },
                });

                await client2.query('COMMIT');
                inTx2 = false;
            } catch (error) {
                if (inTx2) {
                    await client2.query('ROLLBACK').catch((failure) => {
                        rollbackErr2 = failure;
                    });
                }
                throw error;
            } finally {
                client2.release(rollbackErr2);
            }
        } catch (compErr) {
            const safeCode = extractSafeErrorCode(compErr);
            defaultLogger.warn('auth.password_reset_compensate_failed', {
                error_name: compErr?.name || 'Error',
                ...(safeCode ? { error_code: safeCode } : {}),
            });
        }
    }

    async function insertPasswordResetTokenInTx(client, { userId, targetEmail, tokenHash, ttlMinutes }) {
        const { rows: tokenRows } = await client.query(
            `WITH ts AS (
               SELECT GREATEST(
                 clock_timestamp(),
                 COALESCE(
                   (SELECT MAX(created_at) + interval '1 microsecond'
                    FROM public.account_tokens
                    WHERE user_id = $1
                      AND purpose = 'PASSWORD_RESET'),
                   '-infinity'::timestamptz
                 )
               ) AS now_ts
             )
             INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at, created_at)
             SELECT $1, 'PASSWORD_RESET', lower($2), $3::text, ts.now_ts + make_interval(mins => $4), ts.now_ts
             FROM ts
             RETURNING id, created_at, expires_at`,
            [userId, targetEmail, tokenHash, ttlMinutes]
        );
        return tokenRows[0];
    }

    async function requestPasswordReset({ email } = {}) {
        const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!normalizedEmail) {
            return { accepted: true };
        }

        const ttlMinutes = authConfig.passwordResetTtlMinutes || 30;
        const operationId = randomUUID();
        let user = null;
        let insertedToken = null;
        let rawToken = null;

        const client1 = await db.pool.connect();
        let inTx1 = false;
        let rollbackErr1;

        try {
            await client1.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTx1 = true;

            const { rows: userRows } = await client1.query(
                `SELECT id, full_name, email, is_active
         FROM public.users
         WHERE lower(email) = lower($1)
         FOR UPDATE`,
                [normalizedEmail]
            );

            user = userRows[0] || null;
            if (!user || !user.is_active) {
                await client1.query('ROLLBACK');
                inTx1 = false;
                tokenUtil.hashToken(tokenUtil.generateToken());
                return { accepted: true };
            }

            rawToken = tokenUtil.generateToken();
            const tokenHash = tokenUtil.hashToken(rawToken);
            insertedToken = await insertPasswordResetTokenInTx(client1, {
                userId: user.id,
                targetEmail: user.email,
                tokenHash,
                ttlMinutes,
            });

            await auditService.recordAuditLog(client1, {
                actorId: null,
                action: 'USER_PASSWORD_RESET_REQUESTED',
                entityType: 'USER',
                entityId: user.id,
                operationId,
                afterData: {
                    purpose: 'PASSWORD_RESET',
                    expires_at: insertedToken.expires_at,
                },
            });

            await client1.query('COMMIT');
            inTx1 = false;
        } catch (error) {
            if (inTx1) {
                await client1.query('ROLLBACK').catch((failure) => {
                    rollbackErr1 = failure;
                });
            }
            throw error;
        } finally {
            client1.release(rollbackErr1);
        }

        trackMailTask(
            dispatchPasswordResetMail({
                userId: user.id,
                toEmail: user.email,
                toName: user.full_name,
                tokenId: insertedToken.id,
                rawToken,
                expiresAt: insertedToken.expires_at,
                ttlMinutes,
                operationId,
            })
        );

        return { accepted: true };
    }

    async function triggerPasswordResetForUser({ actorId, actorSessionId, targetUserId } = {}) {
        if (!isValidUuid(targetUserId)) {
            throw new AppError('Format ID pengguna harus berupa UUID yang valid.', 400);
        }

        const normalizedTargetId = normalizeUuid(targetUserId);
        const ttlMinutes = authConfig.passwordResetTtlMinutes || 30;
        const operationId = randomUUID();
        let actor = null;
        let targetUser = null;
        let insertedToken = null;
        let rawToken = null;

        const client1 = await db.pool.connect();
        let inTx1 = false;
        let rollbackErr1;

        try {
            await client1.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTx1 = true;

            actor = await verifyActorInTx(client1, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: userRows } = await client1.query(
                `SELECT id, full_name, username, email, role, is_active
                 FROM public.users
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedTargetId]
            );

            targetUser = userRows[0] || null;
            if (!targetUser) {
                throw new AppError('Pengguna tidak ditemukan.', 404);
            }
            if (!targetUser.is_active) {
                throw new AppError(
                    'Pengguna nonaktif tidak dapat menerima tautan reset password.',
                    400
                );
            }
            if (!targetUser.email || !String(targetUser.email).trim()) {
                throw new AppError('Pengguna belum memiliki alamat email yang valid.', 400);
            }

            rawToken = tokenUtil.generateToken();
            const tokenHash = tokenUtil.hashToken(rawToken);
            insertedToken = await insertPasswordResetTokenInTx(client1, {
                userId: targetUser.id,
                targetEmail: targetUser.email,
                tokenHash,
                ttlMinutes,
            });

            await auditService.recordAuditLog(client1, {
                actorId: actor.id,
                action: 'USER_PASSWORD_RESET_TRIGGERED_BY_ADMIN',
                entityType: 'USER',
                entityId: targetUser.id,
                operationId,
                afterData: {
                    purpose: 'PASSWORD_RESET',
                    expires_at: insertedToken.expires_at,
                    target_role: targetUser.role,
                },
            });

            await client1.query('COMMIT');
            inTx1 = false;
        } catch (error) {
            if (inTx1) {
                await client1.query('ROLLBACK').catch((failure) => {
                    rollbackErr1 = failure;
                });
            }
            throw error;
        } finally {
            client1.release(rollbackErr1);
        }

        trackMailTask(
            dispatchPasswordResetMail({
                userId: targetUser.id,
                toEmail: targetUser.email,
                toName: targetUser.full_name,
                tokenId: insertedToken.id,
                rawToken,
                expiresAt: insertedToken.expires_at,
                ttlMinutes,
                operationId,
                auditActorId: actor.id,
            })
        );

        return {
            user_id: targetUser.id,
            expires_at: insertedToken.expires_at,
        };
    }

    async function resetPassword({ token, newPassword } = {}) {
        if (typeof token !== 'string' || !TOKEN_HEX_REGEX.test(token)) {
            throw new AppError(GENERIC_INVALID_RESET_TOKEN_ERROR, 400);
        }

        if (
            typeof newPassword !== 'string' ||
            newPassword.length < 8 ||
            newPassword.length > 128 ||
            newPassword.includes('\u0000') ||
            newPassword.trim().length === 0
        ) {
            throw new AppError('Password baru tidak valid.', 400);
        }

        const tokenHash = tokenUtil.hashToken(token);

        const { rows: preRows } = await db.query(
            `SELECT id, user_id, purpose, target_email, expires_at, used_at,
              (expires_at > clock_timestamp()) AS is_unexpired
       FROM public.account_tokens
       WHERE token = $1
         AND purpose = 'PASSWORD_RESET'`,
            [tokenHash]
        );
        const preToken = preRows[0] || null;
        if (!preToken || preToken.used_at !== null || !preToken.is_unexpired) {
            throw new AppError(GENERIC_INVALID_RESET_TOKEN_ERROR, 400);
        }

        const newPasswordHash = await passwordUtil.hashPassword(newPassword);

        const client = await db.pool.connect();
        let inTransaction = false;
        let rollbackError;

        try {
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows: userRows } = await client.query(
                `SELECT id, email, is_active, must_change_password, version
         FROM public.users
         WHERE id = $1
         FOR UPDATE`,
                [preToken.user_id]
            );

            const lockedUser = userRows[0] || null;
            if (!lockedUser || !lockedUser.is_active) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError(GENERIC_INVALID_RESET_TOKEN_ERROR, 400);
            }

            const { rows: tokenRows } = await client.query(
                `SELECT id, user_id, purpose, target_email, used_at
         FROM public.account_tokens
         WHERE id = $1
           AND user_id = $2
           AND token = $3
           AND purpose = 'PASSWORD_RESET'
         FOR UPDATE`,
                [preToken.id, preToken.user_id, tokenHash]
            );

            const lockedToken = tokenRows[0] || null;
            if (!lockedToken || lockedToken.used_at !== null) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError(GENERIC_INVALID_RESET_TOKEN_ERROR, 400);
            }

            const { rows: [timeCheck] } = await client.query(
                `SELECT (expires_at > clock_timestamp()) AS is_unexpired
         FROM public.account_tokens
         WHERE id = $1
           AND user_id = $2
           AND used_at IS NULL`,
                [lockedToken.id, lockedUser.id]
            );

            if (!timeCheck || !timeCheck.is_unexpired) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError(GENERIC_INVALID_RESET_TOKEN_ERROR, 400);
            }

            const tokenTargetEmail = String(lockedToken.target_email || '').trim().toLowerCase();
            const currentUserEmail = String(lockedUser.email || '').trim().toLowerCase();
            if (tokenTargetEmail !== currentUserEmail) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError(GENERIC_INVALID_RESET_TOKEN_ERROR, 400);
            }

            await client.query(
                `UPDATE public.users
         SET password = $1,
             must_change_password = false,
             version = version + 1,
             updated_at = now()
         WHERE id = $2`,
                [newPasswordHash, lockedUser.id]
            );

            await client.query(
                `UPDATE public.user_sessions
         SET revoked_at = now()
         WHERE user_id = $1
           AND revoked_at IS NULL`,
                [lockedUser.id]
            );

            await client.query(
                `UPDATE public.account_tokens
         SET used_at = now()
         WHERE user_id = $1
           AND purpose = 'PASSWORD_RESET'
           AND used_at IS NULL`,
                [lockedUser.id]
            );

            await auditService.recordAuditLog(client, {
                actorId: lockedUser.id,
                action: 'USER_PASSWORD_RESET_COMPLETED',
                entityType: 'USER',
                entityId: lockedUser.id,
                beforeData: {
                    must_change_password: lockedUser.must_change_password,
                    version: Number(lockedUser.version),
                },
                afterData: {
                    must_change_password: false,
                    version: Number(lockedUser.version) + 1,
                    sessions_revoked: true,
                    reset_tokens_invalidated: true,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return { reset: true };
        } catch (error) {
            if (inTransaction) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw error;
        } finally {
            client.release(rollbackError);
        }
    }

    return {
        init,
        login,
        getSessionContext,
        logout,
        changePassword,
        requestPasswordReset,
        triggerPasswordResetForUser,
        resetPassword,
        flushPendingMailTasks,
    };
}

module.exports = { createAuthService };

