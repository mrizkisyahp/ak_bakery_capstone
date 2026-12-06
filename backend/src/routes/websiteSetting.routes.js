const express = require('express');
const AppError = require('../utils/appError');
const validate = require('../middlewares/validate.middleware');
const { validateQuery } = validate;
const {
    emptyQuerySchema,
    validateWebsiteSettingKey,
    validateWebsiteSettingPayload,
} = require('../validators/websiteSetting.validator');
const { successResponse } = require('../utils/response');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function createWebsiteSettingsRouter({ websiteSettingService, authMiddleware, originCheck }) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const data = await websiteSettingService.listSettings();
                return successResponse(res, 200, 'Daftar pengaturan website.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:key',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const key = validateWebsiteSettingKey(req.params.key);
                const setting = await websiteSettingService.getSettingByKey(key);
                return successResponse(res, 200, 'Detail pengaturan website.', { setting });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.put(
        '/:key',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        requireJsonContentType,
        express.json({ limit: '32kb' }),
        async (req, res, next) => {
            try {
                const key = validateWebsiteSettingKey(req.params.key);
                const validatedBody = validateWebsiteSettingPayload(key, req.body);

                const result = await websiteSettingService.upsertSetting({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    rawKey: key,
                    body: validatedBody,
                });

                return successResponse(
                    res,
                    result.created ? 201 : 200,
                    result.created
                        ? 'Pengaturan website berhasil dibuat.'
                        : 'Pengaturan website berhasil diperbarui.',
                    { setting: result.setting }
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createWebsiteSettingsRouter };
