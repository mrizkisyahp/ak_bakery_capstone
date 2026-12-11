const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createConsignmentBranchSchema,
    updateConsignmentBranchSchema,
    listConsignmentBranchesQuerySchema,
} = require('../validators/channel.validator');
const { successResponse } = require('../utils/response');

function createConsignmentBranchesRouter({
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
        validateQuery(listConsignmentBranchesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    partner_id: partnerId,
                    is_active: rawIsActive,
                    search,
                    sort_by,
                    sort_order,
                } = req.validatedQuery;

                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await consignmentService.listBranches({
                    page,
                    limit,
                    partnerId,
                    isActive,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar cabang konsinyasi.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'cabang konsinyasi'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const branch = await consignmentService.getBranchById(req.params.id);
                return successResponse(res, 200, 'Detail cabang konsinyasi.', { branch });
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
        validate(createConsignmentBranchSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const branch = await consignmentService.createBranch({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Cabang konsinyasi berhasil dibuat.', { branch });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'cabang konsinyasi'),
        express.json({ limit: '10kb' }),
        validate(updateConsignmentBranchSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const branch = await consignmentService.updateBranch({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    branchId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Cabang konsinyasi berhasil diperbarui.', {
                    branch,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createConsignmentBranchesRouter };