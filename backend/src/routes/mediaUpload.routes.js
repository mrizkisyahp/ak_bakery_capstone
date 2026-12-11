const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, emptyQuerySchema } = validate;
const { uploadSingleImage } = require('../middlewares/upload.middleware');
const { uploadGenericMediaFieldsSchema } = require('../validators/media.validator');
const { successResponse } = require('../utils/response');

function createMediaUploadRouter({
    mediaService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.post(
        '/upload',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(emptyQuerySchema),
        uploadSingleImage,
        validate(uploadGenericMediaFieldsSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const media = await mediaService.uploadStandaloneImage({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    file: req.file,
                    folder: req.body.folder,
                });

                return successResponse(res, 201, 'Gambar berhasil diunggah.', { media });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createMediaUploadRouter };
