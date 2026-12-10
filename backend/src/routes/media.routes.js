const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const { uploadSingleImage } = require('../middlewares/upload.middleware');
const { uploadImageFieldsSchema, updateImageSchema } = require('../validators/media.validator');
const { successResponse } = require('../utils/response');

function mountMediaRoutes(
    router,
    { parentType, parentLabel, mediaService, authMiddleware }
) {
    const { requireAuth, requireRole } = authMiddleware;

    router.get(
        '/:id/images',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', parentLabel),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const data = await mediaService.listImages({
                    actorRole: req.auth.user.role,
                    parentType,
                    parentId: req.params.id,
                });

                return successResponse(res, 200, `Daftar gambar ${parentLabel}.`, data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/images',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', parentLabel),
        uploadSingleImage,
        validate(uploadImageFieldsSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const image = await mediaService.uploadImage({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    parentType,
                    parentId: req.params.id,
                    file: req.file,
                    options: req.body,
                });

                return successResponse(res, 201, `Gambar ${parentLabel} berhasil diunggah.`, {
                    image,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id/images/:imageId',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', parentLabel),
        validateUuidParam('imageId', 'gambar'),
        express.json({ limit: '10kb' }),
        validate(updateImageSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const image = await mediaService.updateImage({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    parentType,
                    parentId: req.params.id,
                    imageId: req.params.imageId,
                    data: req.body,
                });

                return successResponse(res, 200, `Gambar ${parentLabel} berhasil diperbarui.`, {
                    image,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.delete(
        '/:id/images/:imageId',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', parentLabel),
        validateUuidParam('imageId', 'gambar'),
        async (req, res, next) => {
            try {
                const result = await mediaService.deleteImage({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    parentType,
                    parentId: req.params.id,
                    imageId: req.params.imageId,
                });

                return successResponse(res, 200, `Gambar ${parentLabel} berhasil dihapus.`, result);
            } catch (error) {
                return next(error);
            }
        }
    );
}

module.exports = { mountMediaRoutes };
