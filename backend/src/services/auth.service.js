const defaultDb = require('../config/db');
const defaultPasswordUtil = require('../utils/password.util');
const defaultTokenUtil = require('../utils/token.util');
const AppError = require('../utils/appError');

const GENERIC_LOGIN_ERROR = 'Username/email atau password salah.';
const TOKEN_HEX_REGEX = /^[0-9a-f]{64}$/;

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
}) {
    let dummyHashPromise = null;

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

    return { init, login, getSessionContext, logout };
}

module.exports = { createAuthService };

