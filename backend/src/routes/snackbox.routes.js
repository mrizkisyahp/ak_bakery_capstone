const express = require('express');
const AppError = require('../utils/appError');
const { SUPERADMIN_ONLY_SNACKBOX_FIELDS } = require('../services/snackbox.service');
const { mountMediaRoutes } = require('./media.routes');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createSnackboxSchema,
    updateSnackboxSchema,
    listSnackboxesQuerySchema,
    listSnackboxVersionsQuerySchema,
} = require('../validators/snackbox.validator');
const { successResponse } = require('../utils/response');

function parseOptionalBooleanQuery(rawValue) {
    if (rawValue === 'true') return true;
    if (rawValue === 'false') return false;
    return undefined;
}

function rejectAdminSnackboxMasterFields(req, res, next) {
    if (
        req.auth &&
        req.auth.user &&
        req.auth.user.role === 'ADMIN' &&
        req.body &&
        typeof req.body === 'object' &&
        !Array.isArray(req.body)
    ) {
        const hasForbiddenField = SUPERADMIN_ONLY_SNACKBOX_FIELDS.some(
            (field) =>
                Object.prototype.hasOwnProperty.call(req.body, field) &&
                req.body[field] !== undefined
        );
        if (hasForbiddenField) {
            return next(
                new AppError(
                    'Role ADMIN tidak diizinkan mengubah field master snackbox, biaya kemasan, atau komposisi item.',
                    403
                )
            );
        }
    }

    return next();
}

function createSnackboxesRouter({
    snackboxService,
    mediaService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(listSnackboxesQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, is_active, is_published, search, sort_by, sort_order } =
                    req.validatedQuery;

                const data = await snackboxService.listSnackboxes({
                    actorRole: req.auth.user.role,
                    page,
                    limit,
                    isActive: parseOptionalBooleanQuery(is_active),
                    isPublished: parseOptionalBooleanQuery(is_published),
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar snackbox.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'snackbox'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const snackbox = await snackboxService.getSnackboxById({
                    actorRole: req.auth.user.role,
                    snackboxId: req.params.id,
                });

                return successResponse(res, 200, 'Detail snackbox.', { snackbox });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '32kb' }),
        validate(createSnackboxSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const snackbox = await snackboxService.createSnackbox({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Snackbox berhasil dibuat.', { snackbox });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'snackbox'),
        express.json({ limit: '32kb' }),
        rejectAdminSnackboxMasterFields,
        validate(updateSnackboxSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const snackbox = await snackboxService.updateSnackbox({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    snackboxId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Snackbox berhasil diperbarui.', { snackbox });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id/versions',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'snackbox'),
        validateQuery(listSnackboxVersionsQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, from_date, to_date, sort_order } = req.validatedQuery;
                const data = await snackboxService.listSnackboxVersions({
                    actorRole: req.auth.user.role,
                    snackboxId: req.params.id,
                    page,
                    limit,
                    fromDate: from_date,
                    toDate: to_date,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Riwayat versi snackbox.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    if (mediaService) {
        mountMediaRoutes(router, {
            parentType: 'SNACKBOX',
            parentLabel: 'snackbox',
            mediaService,
            authMiddleware,
        });
    }

    return router;
}

module.exports = { createSnackboxesRouter };
