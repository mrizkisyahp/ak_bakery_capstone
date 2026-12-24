const defaultDb = require('../config/db');
const defaultPasswordUtil = require('../utils/password.util');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const {
    escapeLikePattern,
    normalizeUuid,
    buildPaginationMeta,
} = require('../utils/query.util');

const USER_PUBLIC_COLUMNS = `
  id, full_name, username, email, phone_number, address,
  role, is_active, must_change_password, version, created_at, updated_at
`;

const USER_PUBLIC_COLUMNS_ALIASED = `
  u.id, u.full_name, u.username, u.email, u.phone_number, u.address,
  u.role, u.is_active, u.must_change_password, u.version, u.created_at, u.updated_at,
  (
    SELECT MAX(COALESCE(us.last_seen_at, us.created_at))
    FROM public.user_sessions us
    WHERE us.user_id = u.id
  ) AS last_login_at
`;

function formatUserProfile(row) {
    return {
        id: row.id,
        full_name: row.full_name,
        username: row.username,
        email: row.email,
        phone_number: row.phone_number,
        address: row.address,
        role: row.role,
        is_active: row.is_active,
        must_change_password: row.must_change_password,
        version: Number(row.version),
        last_login_at: row.last_login_at ?? null,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function mapPgUserError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        if (error.constraint === 'uq_users_username_ci') {
            return new AppError('Username sudah digunakan.', 409);
        }
        if (error.constraint === 'uq_users_email_ci') {
            return new AppError('Email sudah digunakan.', 409);
        }
        return new AppError('Data akun bentrok dengan data yang sudah ada.', 409);
    }

    if (error.code === '23514' && error.constraint === 'ck_users_username_no_at') {
        return new AppError('Username tidak boleh mengandung karakter @.', 400);
    }

    return error;
}

async function verifyActorSessionInTx(client, { actorId, actorSessionId }) {
    const { rows: sessionRows } = await client.query(
        `SELECT id, revoked_at
     FROM public.user_sessions
     WHERE id = $1
       AND user_id = $2
     FOR SHARE`,
        [actorSessionId, actorId]
    );

    const lockedSession = sessionRows[0];
    if (!lockedSession || lockedSession.revoked_at !== null) {
        return false;
    }

    const { rows: [timeCheck] } = await client.query(
        `SELECT (expires_at > clock_timestamp()) AS is_unexpired
     FROM public.user_sessions
     WHERE id = $1
       AND user_id = $2
       AND revoked_at IS NULL`,
        [actorSessionId, actorId]
    );

    return Boolean(timeCheck && timeCheck.is_unexpired);
}

function createUserService({
    db = defaultDb,
    passwordUtil = defaultPasswordUtil,
    auditService = createAuditService({ db }),
}) {
    async function listUsers({ page = 1, limit = 20, role, isActive, search } = {}) {
        const conditions = [];
        const params = [];

        if (role !== undefined) {
            params.push(role);
            conditions.push(`u.role = $${params.length}`);
        }

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`u.is_active = $${params.length}`);
        }

        if (typeof search === 'string' && search.length > 0) {
            params.push(`%${escapeLikePattern(search)}%`);
            const pIdx = params.length;
            conditions.push(
                `(u.full_name ILIKE $${pIdx} ESCAPE '\\' OR u.username ILIKE $${pIdx} ESCAPE '\\' OR u.email ILIKE $${pIdx} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `SELECT count(*)::int AS total FROM public.users u ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
      SELECT ${USER_PUBLIC_COLUMNS_ALIASED}
      FROM public.users u
      ${whereClause}
      ORDER BY u.created_at DESC, u.id DESC
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
    `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            users: rows.map(formatUserProfile),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getUserById(userId) {
        const normalizedUserId = normalizeUuid(userId);
        const { rows } = await db.query(
            `SELECT ${USER_PUBLIC_COLUMNS_ALIASED}
       FROM public.users u
       WHERE u.id = $1`,
            [normalizedUserId]
        );

        const user = rows[0];
        if (!user) {
            throw new AppError('Pengguna tidak ditemukan.', 404);
        }

        return formatUserProfile(user);
    }

    async function createUser({ actorId, actorSessionId, data }) {
        const normalizedActorId = normalizeUuid(actorId);
        if (!normalizedActorId || !actorSessionId) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        const passwordHash = await passwordUtil.hashPassword(data.temporary_password);

        const client = await db.pool.connect();
        let inTransaction = false;
        let rollbackError;

        try {
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows: actorRows } = await client.query(
                `SELECT id, role, is_active
         FROM public.users
         WHERE id = $1
         FOR SHARE`,
                [normalizedActorId]
            );
            const actor = actorRows[0];

            if (!actor || !actor.is_active) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            if (actor.role !== 'SUPERADMIN') {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
            }

            const sessionValid = await verifyActorSessionInTx(client, {
                actorId: normalizedActorId,
                actorSessionId,
            });
            if (!sessionValid) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.users (
           full_name, username, email, password, phone_number, address, role, is_active, must_change_password
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, true)
         RETURNING ${USER_PUBLIC_COLUMNS}`,
                [
                    data.full_name,
                    data.username,
                    data.email,
                    passwordHash,
                    data.phone_number,
                    data.address,
                    data.role,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: normalizedActorId,
                action: 'USER_CREATED',
                entityType: 'USER',
                entityId: inserted.id,
                beforeData: null,
                afterData: {
                    username: inserted.username,
                    role: inserted.role,
                    is_active: inserted.is_active,
                    must_change_password: inserted.must_change_password,
                    version: Number(inserted.version),
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatUserProfile(inserted);
        } catch (error) {
            if (inTransaction) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgUserError(error);
        } finally {
            client.release(rollbackError);
        }
    }

    async function updateUserByOwner({ actorId, actorSessionId, targetUserId, data }) {
        const normalizedActorId = normalizeUuid(actorId);
        const normalizedTargetId = normalizeUuid(targetUserId);

        if (!normalizedActorId || !actorSessionId) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        const mightReduceSuperadmin =
            (data.role !== undefined && data.role !== 'SUPERADMIN') || data.is_active === false;

        const client = await db.pool.connect();
        let inTransaction = false;
        let rollbackError;

        try {
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            if (mightReduceSuperadmin) {
                await client.query("SELECT pg_advisory_xact_lock(hashtext('ak_bakery_superadmin_quorum'))");
            }

            let actor = null;
            let targetUser = null;

            if (normalizedActorId === normalizedTargetId) {
                const { rows } = await client.query(
                    `SELECT ${USER_PUBLIC_COLUMNS}
           FROM public.users
           WHERE id = $1
           FOR UPDATE`,
                    [normalizedTargetId]
                );
                actor = rows[0] || null;
                targetUser = rows[0] || null;
            } else if (normalizedActorId < normalizedTargetId) {
                const { rows: actorRows } = await client.query(
                    `SELECT id, role, is_active
           FROM public.users
           WHERE id = $1
           FOR SHARE`,
                    [normalizedActorId]
                );
                actor = actorRows[0] || null;

                const { rows: targetRows } = await client.query(
                    `SELECT ${USER_PUBLIC_COLUMNS}
           FROM public.users
           WHERE id = $1
           FOR UPDATE`,
                    [normalizedTargetId]
                );
                targetUser = targetRows[0] || null;
            } else {
                const { rows: targetRows } = await client.query(
                    `SELECT ${USER_PUBLIC_COLUMNS}
           FROM public.users
           WHERE id = $1
           FOR UPDATE`,
                    [normalizedTargetId]
                );
                targetUser = targetRows[0] || null;

                const { rows: actorRows } = await client.query(
                    `SELECT id, role, is_active
           FROM public.users
           WHERE id = $1
           FOR SHARE`,
                    [normalizedActorId]
                );
                actor = actorRows[0] || null;
            }

            if (!actor || !actor.is_active) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            if (actor.role !== 'SUPERADMIN') {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
            }

            const sessionValid = await verifyActorSessionInTx(client, {
                actorId: normalizedActorId,
                actorSessionId,
            });
            if (!sessionValid) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            if (!targetUser) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Pengguna tidak ditemukan.', 404);
            }

            if (data.version !== undefined && String(targetUser.version) !== String(data.version)) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Data akun telah berubah oleh proses lain. Muat ulang dan coba lagi.', 409, 'STALE_VERSION');
            }

            const nextFullName = data.full_name !== undefined ? data.full_name : targetUser.full_name;
            const nextUsername = data.username !== undefined ? data.username : targetUser.username;
            const nextEmail = data.email !== undefined ? data.email : targetUser.email;
            const nextPhone = data.phone_number !== undefined ? data.phone_number : targetUser.phone_number;
            const nextAddress = data.address !== undefined ? data.address : targetUser.address;
            const nextRole = data.role !== undefined ? data.role : targetUser.role;
            const nextIsActive = data.is_active !== undefined ? data.is_active : targetUser.is_active;

            if (
                targetUser.role === 'SUPERADMIN' &&
                targetUser.is_active === true &&
                (nextRole !== 'SUPERADMIN' || nextIsActive === false)
            ) {
                const { rows: [quorumRow] } = await client.query(
                    `SELECT count(*)::int AS active_superadmins
           FROM public.users
           WHERE role = 'SUPERADMIN'
             AND is_active = true`
                );

                if (!quorumRow || quorumRow.active_superadmins <= 1) {
                    await client.query('ROLLBACK');
                    inTransaction = false;
                    throw new AppError('Minimal satu SUPERADMIN aktif harus tetap tersedia.', 409);
                }
            }

            const { rows: [updated] } = await client.query(
                `UPDATE public.users
         SET full_name = $1,
             username = $2,
             email = $3,
             phone_number = $4,
             address = $5,
             role = $6,
             is_active = $7,
             version = version + 1,
             updated_at = now()
         WHERE id = $8
         RETURNING ${USER_PUBLIC_COLUMNS}`,
                [
                    nextFullName,
                    nextUsername,
                    nextEmail,
                    nextPhone,
                    nextAddress,
                    nextRole,
                    nextIsActive,
                    normalizedTargetId,
                ]
            );

            const shouldRevokeSessions =
                nextRole !== targetUser.role ||
                (targetUser.is_active === true && nextIsActive === false);

            if (shouldRevokeSessions) {
                await client.query(
                    `UPDATE public.user_sessions
           SET revoked_at = now()
           WHERE user_id = $1
             AND revoked_at IS NULL`,
                    [normalizedTargetId]
                );
            }

            const emailChanged = nextEmail.toLowerCase() !== targetUser.email.toLowerCase();
            const shouldInvalidateResetTokens = emailChanged || shouldRevokeSessions;
            if (shouldInvalidateResetTokens) {
                await client.query(
                    `UPDATE public.account_tokens
           SET used_at = now()
           WHERE user_id = $1
             AND purpose = 'PASSWORD_RESET'
             AND used_at IS NULL`,
                    [normalizedTargetId]
                );
            }

            const changedFields = [];
            if (nextFullName !== targetUser.full_name) changedFields.push('full_name');
            if (nextUsername !== targetUser.username) changedFields.push('username');
            if (emailChanged) changedFields.push('email');
            if (nextPhone !== targetUser.phone_number) changedFields.push('phone_number');
            if (nextAddress !== targetUser.address) changedFields.push('address');
            if (nextRole !== targetUser.role) changedFields.push('role');
            if (nextIsActive !== targetUser.is_active) changedFields.push('is_active');

            await auditService.recordAuditLog(client, {
                actorId: normalizedActorId,
                action: 'USER_UPDATED_BY_OWNER',
                entityType: 'USER',
                entityId: normalizedTargetId,
                beforeData: {
                    username: targetUser.username,
                    role: targetUser.role,
                    is_active: targetUser.is_active,
                    version: Number(targetUser.version),
                },
                afterData: {
                    username: updated.username,
                    role: updated.role,
                    is_active: updated.is_active,
                    version: Number(updated.version),
                    changed_fields: changedFields,
                    sessions_revoked: shouldRevokeSessions,
                    reset_tokens_invalidated: shouldInvalidateResetTokens,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return {
                user: formatUserProfile(updated),
                sessionsRevoked: shouldRevokeSessions,
                revokedOwnSessions: shouldRevokeSessions && normalizedActorId === normalizedTargetId,
            };
        } catch (error) {
            if (inTransaction) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgUserError(error);
        } finally {
            client.release(rollbackError);
        }
    }

    async function updateSelfProfile({ userId, sessionId, data }) {
        const normalizedUserId = normalizeUuid(userId);
        if (!normalizedUserId || !sessionId) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        const client = await db.pool.connect();
        let inTransaction = false;
        let rollbackError;

        try {
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows: userRows } = await client.query(
                `SELECT ${USER_PUBLIC_COLUMNS}
         FROM public.users
         WHERE id = $1
         FOR UPDATE`,
                [normalizedUserId]
            );
            const user = userRows[0];

            if (!user || !user.is_active) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            const { rows: sessionRows } = await client.query(
                `SELECT id, revoked_at
         FROM public.user_sessions
         WHERE id = $1
           AND user_id = $2
         FOR UPDATE`,
                [sessionId, normalizedUserId]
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
                [sessionId, normalizedUserId]
            );
            if (!timeCheck || !timeCheck.is_unexpired) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
            }

            if (data.version !== undefined && String(user.version) !== String(data.version)) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Data akun telah berubah oleh proses lain. Muat ulang dan coba lagi.', 409, 'STALE_VERSION');
            }

            const nextFullName = data.full_name !== undefined ? data.full_name : user.full_name;
            const nextEmail = data.email !== undefined ? data.email : user.email;
            const nextPhone = data.phone_number !== undefined ? data.phone_number : user.phone_number;
            const nextAddress = data.address !== undefined ? data.address : user.address;

            const { rows: [updated] } = await client.query(
                `UPDATE public.users
         SET full_name = $1,
             email = $2,
             phone_number = $3,
             address = $4,
             version = version + 1,
             updated_at = now()
         WHERE id = $5
         RETURNING ${USER_PUBLIC_COLUMNS}`,
                [nextFullName, nextEmail, nextPhone, nextAddress, normalizedUserId]
            );

            const emailChanged = nextEmail.toLowerCase() !== user.email.toLowerCase();
            if (emailChanged) {
                await client.query(
                    `UPDATE public.account_tokens
           SET used_at = now()
           WHERE user_id = $1
             AND purpose = 'PASSWORD_RESET'
             AND used_at IS NULL`,
                    [normalizedUserId]
                );
            }

            const changedFields = [];
            if (nextFullName !== user.full_name) changedFields.push('full_name');
            if (emailChanged) changedFields.push('email');
            if (nextPhone !== user.phone_number) changedFields.push('phone_number');
            if (nextAddress !== user.address) changedFields.push('address');

            await auditService.recordAuditLog(client, {
                actorId: normalizedUserId,
                action: 'USER_SELF_PROFILE_UPDATED',
                entityType: 'USER',
                entityId: normalizedUserId,
                beforeData: {
                    version: Number(user.version),
                },
                afterData: {
                    version: Number(updated.version),
                    changed_fields: changedFields,
                    reset_tokens_invalidated: emailChanged,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return {
                user: formatUserProfile(updated),
            };
        } catch (error) {
            if (inTransaction) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgUserError(error);
        } finally {
            client.release(rollbackError);
        }
    }

    return {
        listUsers,
        getUserById,
        createUser,
        updateUserByOwner,
        updateSelfProfile,
    };
}

module.exports = { createUserService };
