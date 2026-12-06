const express = require('express');
const validate = require('../middlewares/validate.middleware');
const {
    createUserSchema,
    updateUserByOwnerSchema,
    updateSelfProfileSchema,
    listUsersQuerySchema,
    uuidParamSchema,
} = require('../validators/user.validator');
const { successResponse } = require('../utils/response');
const { getSessionCookieOptions } = require('../utils/cookie.util');

function validateQuery(schema) {
    return (req, res, next) => {
        const { error, value } = schema.validate(req.query, {
            abortEarly: false,
            stripUnknown: false,
        });

        if (error) {
            error.isJoi = true;
            return next(error);
        }

        req.validatedQuery = value;
        return next();
    };
}

function validateUuidParam(paramName) {
    return (req, res, next) => {
        const { error, value } = uuidParamSchema.validate(req.params[paramName], {
            abortEarly: false,
        });

        if (error) {
            error.isJoi = true;
            return next(error);
        }

        req.params[paramName] = value;
        return next();
    };
}

function createUsersRouter({
    authConfig,
    userService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get('/me', requireAuth({ allowMustChangePassword: true }), async (req, res, next) => {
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
        validateUuidParam('id'),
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
        validateUuidParam('id'),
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

    return router;
}

module.exports = { createUsersRouter };
