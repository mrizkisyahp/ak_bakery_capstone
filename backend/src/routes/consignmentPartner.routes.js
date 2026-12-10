const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createConsignmentPartnerSchema,
    updateConsignmentPartnerSchema,
    listConsignmentPartnersQuerySchema,
} = require('../validators/channel.validator');
const { successResponse } = require('../utils/response');

function createConsignmentPartnersRouter({
    consignmentService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(listConsignmentPartnersQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, is_active: rawIsActive, search, sort_by, sort_order } =
                    req.validatedQuery;

                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await consignmentService.listPartners({
                    page,
                    limit,
                    isActive,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar mitra konsinyasi.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'mitra konsinyasi'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const partner = await consignmentService.getPartnerById(req.params.id);
                return successResponse(res, 200, 'Detail mitra konsinyasi.', { partner });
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
        validate(createConsignmentPartnerSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const partner = await consignmentService.createPartner({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Mitra konsinyasi berhasil dibuat.', { partner });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'mitra konsinyasi'),
        express.json({ limit: '10kb' }),
        validate(updateConsignmentPartnerSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const partner = await consignmentService.updatePartner({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    partnerId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Mitra konsinyasi berhasil diperbarui.', {
                    partner,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createConsignmentPartnersRouter };