const AppError = require('../utils/appError');
const { parseCookie } = require('../utils/cookie.util');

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

    function noStoreAuthHeaders(req, res, next) {
        res.set('Cache-Control', 'no-store');
        res.set('Pragma', 'no-cache');
        return next();
    }

    return { requireAuth, noStoreAuthHeaders };
}

module.exports = { createAuthMiddleware };