const express = require('express');
const AppError = require('../utils/appError');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createUserSchema,
    updateUserByOwnerSchema,
    updateSelfProfileSchema,
    listUsersQuerySchema,
} = require('../validators/user.validator');
const { successResponse } = require('../utils/response');
const { getSessionCookieOptions } = require('../utils/cookie.util');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function createUsersRouter({
    authConfig,
    userService,
    authService,
    authMiddleware,
    originCheck,
    adminPasswordResetRateLimiter = (_req, _res, next) => next(),
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get('/me', requireAuth({ allowMustChangePassword: true }), validateQuery(emptyQuerySchema), async (req, res, next) => {
        try {
            const user = await userService.getUserById(req.auth.user.id);
            return successResponse(res, 200, 'Profil akun aktif.', { user });
        } catch (error) {
            return next(error);
        }
    });

    router.patch(
        '/me',
        requireAuth(),
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(updateSelfProfileSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await userService.updateSelfProfile({
                    userId: req.auth.user.id,
                    sessionId: req.auth.sessionId,
                    data: req.body,
                });
                return successResponse(res, 200, 'Profil berhasil diperbarui.', {
                    user: result.user,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(listUsersQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, role, is_active: rawIsActive, search } = req.validatedQuery;
                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await userService.listUsers({
                    page,
                    limit,
                    role,
                    isActive,
                    search,
                });

                return successResponse(res, 200, 'Daftar pengguna.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pengguna'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const user = await userService.getUserById(req.params.id);
                return successResponse(res, 200, 'Detail pengguna.', { user });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(createUserSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const user = await userService.createUser({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });
                return successResponse(res, 201, 'Pengguna berhasil dibuat.', { user });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pengguna'),
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(updateUserByOwnerSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await userService.updateUserByOwner({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    targetUserId: req.params.id,
                    data: req.body,
                });

                if (result.revokedOwnSessions) {
                    res.clearCookie(authConfig.sessionCookieName, getSessionCookieOptions(authConfig));
                }

                return successResponse(res, 200, 'Pengguna berhasil diperbarui.', {
                    user: result.user,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/reset-password',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pengguna'),
        validateQuery(emptyQuerySchema),
        adminPasswordResetRateLimiter,
        async (req, res, next) => {
            try {
                const data = await authService.triggerPasswordResetForUser({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    targetUserId: req.params.id,
                });

                return successResponse(
                    res,
                    200,
                    'Tautan reset password telah dikirim ke email pengguna.',
                    data
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createUsersRouter };
