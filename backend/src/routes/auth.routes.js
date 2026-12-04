const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { loginSchema, changePasswordSchema } = require('../validators/auth.validator');
const { successResponse } = require('../utils/response');
const { getSessionCookieOptions } = require('../utils/cookie.util');

function createAuthRouter({
    authConfig,
    authService,
    authMiddleware,
    originCheck,
    loginRateLimiter,
    changePasswordRateLimiter,
}) {
    const router = express.Router();
    const { requireAuth } = authMiddleware;

    router.use(originCheck);

    router.post(
        '/login',
        express.json({ limit: '10kb' }),
        validate(loginSchema, { stripUnknown: false }),
        loginRateLimiter,
        async (req, res, next) => {
            try {
                const result = await authService.login(req.body);
                loginRateLimiter.clearAccountBucket(req);

                res.cookie(
                    authConfig.sessionCookieName,
                    result.rawToken,
                    getSessionCookieOptions(authConfig, { maxAgeMs: authConfig.sessionTtlMs })
                );

                return successResponse(res, 200, 'Login berhasil.', {
                    user: result.user,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get('/me', requireAuth({ allowMustChangePassword: true }), (req, res) => {
        return successResponse(res, 200, 'Data sesi aktif.', {
            user: req.auth.user,
        });
    });

    router.post(
        '/logout',
        requireAuth({ allowMustChangePassword: true }),
        async (req, res, next) => {
            try {
                await authService.logout(req.rawSessionToken);
                res.clearCookie(authConfig.sessionCookieName, getSessionCookieOptions(authConfig));
                return successResponse(res, 200, 'Logout berhasil.', null);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/change-password',
        requireAuth({ allowMustChangePassword: true }),
        express.json({ limit: '10kb' }),
        validate(changePasswordSchema, { stripUnknown: false }),
        changePasswordRateLimiter,
        async (req, res, next) => {
            try {
                const result = await authService.changePassword({
                    userId: req.auth.user.id,
                    sessionId: req.auth.sessionId,
                    currentPassword: req.body.current_password,
                    newPassword: req.body.new_password,
                });
                changePasswordRateLimiter.clearAccountBucket(req);

                res.cookie(
                    authConfig.sessionCookieName,
                    result.rawToken,
                    getSessionCookieOptions(authConfig, { maxAgeMs: authConfig.sessionTtlMs })
                );

                return successResponse(res, 200, 'Password berhasil diperbarui.', {
                    user: result.user,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createAuthRouter };