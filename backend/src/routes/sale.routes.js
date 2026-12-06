const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const { requireIdempotencyKey } = require('../middlewares/idempotency.middleware');
const {
    createPosSaleSchema,
    listPosMyHistoryQuerySchema,
    emptyQuerySchema,
} = require('../validators/sale.validator');
const { successResponse } = require('../utils/response');

function createSalesRouter({
    saleService,
    authMiddleware,
    eventAssignmentMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;
    const { requireActiveEventAssignment } = eventAssignmentMiddleware;

    router.use(originCheck);

    router.post(
        '/pos',
        requireAuth(),
        requireRole('SUPERADMIN', 'SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: true }),
        requireIdempotencyKey({ required: true }),
        express.json({ limit: '64kb' }),
        validate(createPosSaleSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const outcome = await saleService.createPosSale({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    idempotencyKey: req.idempotencyKey,
                    data: req.body,
                });

                if (outcome.replayed) {
                    res.set('Idempotency-Replayed', 'true');
                }

                return successResponse(
                    res,
                    outcome.statusCode || 201,
                    'Penjualan POS berhasil dicatat.',
                    outcome.data
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/pos/my-history',
        requireAuth(),
        requireRole('SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: false }),
        validateQuery(listPosMyHistoryQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    payment_method: paymentMethod,
                    status,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await saleService.listMyPosSales({
                    actorId: req.auth.user.id,
                    activePeriodId: req.activeAssignment.period_id,
                    page,
                    limit,
                    paymentMethod,
                    status,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Riwayat penjualan POS hari ini.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/pos/my-history/:id',
        requireAuth(),
        requireRole('SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: false }),
        validateUuidParam('id', 'penjualan POS'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const sale = await saleService.getMyPosSaleById({
                    actorId: req.auth.user.id,
                    activePeriodId: req.activeAssignment.period_id,
                    saleId: req.params.id,
                });

                return successResponse(res, 200, 'Detail penjualan POS.', { sale });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createSalesRouter };
