const AppError = require('./appError');
const { normalizeUuid, isValidUuid } = require('./query.util');

async function verifyActorInTx(client, { actorId, actorSessionId, allowedRoles } = {}) {
    if (!isValidUuid(actorId) || !isValidUuid(actorSessionId)) {
        throw new AppError('Sesi tidak valid.', 401);
    }

    const normalizedActorId = normalizeUuid(actorId);
    const normalizedSessionId = normalizeUuid(actorSessionId);

    const { rows: actorRows } = await client.query(
        `SELECT id, role, is_active, username, full_name
         FROM public.users
         WHERE id = $1
         FOR SHARE`,
        [normalizedActorId]
    );
    const actor = actorRows[0];

    if (!actor || !actor.is_active) {
        throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
    }

    if (Array.isArray(allowedRoles) && !allowedRoles.includes(actor.role)) {
        throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
    }

    const { rows: sessionRows } = await client.query(
        `SELECT id, revoked_at
         FROM public.user_sessions
         WHERE id = $1
           AND user_id = $2
         FOR SHARE`,
        [normalizedSessionId, normalizedActorId]
    );
    const lockedSession = sessionRows[0];

    if (!lockedSession || lockedSession.revoked_at !== null) {
        throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
    }

    const { rows: [timeCheck] } = await client.query(
        `SELECT (expires_at > clock_timestamp()) AS is_unexpired
         FROM public.user_sessions
         WHERE id = $1
           AND user_id = $2
           AND revoked_at IS NULL`,
        [normalizedSessionId, normalizedActorId]
    );

    if (!timeCheck || !timeCheck.is_unexpired) {
        throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
    }

    return {
        id: actor.id,
        role: actor.role,
        username: actor.username,
        full_name: actor.full_name ?? null,
    };
}

module.exports = {
    verifyActorInTx,
};
