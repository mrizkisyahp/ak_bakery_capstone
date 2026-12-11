const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, emptyQuerySchema } = validate;
const {
    loginSchema,
    changePasswordSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
} = require('../validators/auth.validator');
const AppError = require('../utils/appError');
const { successResponse } = require('../utils/response');
const { getSessionCookieOptions } = require('../utils/cookie.util');
const { defaultLogger } = require('../utils/logger.util');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function createAuthRouter({
    authConfig,
    authService,
    authMiddleware,
    originCheck,
    loginRateLimiter,
    changePasswordRateLimiter,
    forgotPasswordRateLimiter,
    resetPasswordRateLimiter,
}) {
    const router = express.Router();
    const { requireAuth } = authMiddleware;

    router.use(originCheck);

    router.post(
        '/login',
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(loginSchema, { stripUnknown: false }),
        loginRateLimiter,
        async (req, res, next) => {
            try {
                const result = await authService.login(req.body);
                try {
                    await loginRateLimiter.clearAccountBucket(req);
                } catch (clearErr) {
                    defaultLogger.warn('ratelimit.clear_bucket_failed', {
                        namespace: 'login',
                        error_name: clearErr?.name || 'Error',
                    });
                }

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

    router.get('/me', requireAuth({ allowMustChangePassword: true }), validateQuery(emptyQuerySchema), (req, res) => {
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
        requireJsonContentType,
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
                try {
                    await changePasswordRateLimiter.clearAccountBucket(req);
                } catch (clearErr) {
                    defaultLogger.warn('ratelimit.clear_bucket_failed', {
                        namespace: 'change_password',
                        error_name: clearErr?.name || 'Error',
                    });
                }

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

    router.post(
        '/forgot-password',
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(forgotPasswordSchema, { stripUnknown: false }),
        forgotPasswordRateLimiter,
        async (req, res, next) => {
            try {
                await authService.requestPasswordReset({ email: req.body.email });
                return successResponse(
                    res,
                    200,
                    'Jika email terdaftar dan aktif, tautan reset password telah dikirim.',
                    null
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/reset-password',
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(resetPasswordSchema, { stripUnknown: false }),
        resetPasswordRateLimiter,
        async (req, res, next) => {
            try {
                await authService.resetPassword({
                    token: req.body.token,
                    newPassword: req.body.new_password,
                });
                res.clearCookie(authConfig.sessionCookieName, getSessionCookieOptions(authConfig));
                return successResponse(
                    res,
                    200,
                    'Password berhasil direset. Silakan login kembali dengan password baru Anda.',
                    null
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createAuthRouter };