const AppError = require('../utils/appError');
const { parseCookie } = require('../utils/cookie.util');

const VALID_ROLES = new Set(['SUPERADMIN', 'ADMIN', 'SPG']);

function createAuthMiddleware({ authService, authConfig }) {
    function requireAuth({ allowMustChangePassword = false } = {}) {
        return async function authenticate(req, res, next) {
            try {
                const rawToken = parseCookie(req.headers.cookie, authConfig.sessionCookieName);
                if (!rawToken) {
                    return next(new AppError('Autentikasi diperlukan.', 401));
                }

                const session = await authService.getSessionContext(rawToken);

                if (session.user.must_change_password && !allowMustChangePassword) {
                    return next(new AppError('Anda wajib mengganti password terlebih dahulu.', 403));
                }

                req.auth = session;
                req.rawSessionToken = rawToken;
                return next();
            } catch (error) {
                return next(error);
            }
        };
    }

    function requireRole(...allowedRoles) {
        if (allowedRoles.length === 0) {
            throw new Error('requireRole membutuhkan minimal satu role yang diizinkan.');
        }

        for (const role of allowedRoles) {
            if (typeof role !== 'string' || !VALID_ROLES.has(role)) {
                throw new Error(`Role tidak valid pada requireRole: "${role}".`);
            }
        }

        const allowedSet = new Set(allowedRoles);

        return function authorizeRole(req, res, next) {
            if (!req.auth || !req.auth.user || typeof req.auth.user.role !== 'string') {
                return next(new AppError('Autentikasi diperlukan.', 401));
            }

            if (!allowedSet.has(req.auth.user.role)) {
                return next(new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403));
            }

            return next();
        };
    }

    function noStoreAuthHeaders(req, res, next) {
        res.set('Cache-Control', 'no-store');
        res.set('Pragma', 'no-cache');
        return next();
    }

    return { requireAuth, requireRole, noStoreAuthHeaders };
}

module.exports = { createAuthMiddleware };