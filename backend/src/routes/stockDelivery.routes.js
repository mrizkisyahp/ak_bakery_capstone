const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const { requireIdempotencyKey } = require('../middlewares/idempotency.middleware');
const {
    createStockDeliverySchema,
    listStockDeliveriesQuerySchema,
} = require('../validators/stock.validator');
const { successResponse } = require('../utils/response');

function createStockDeliveriesRouter({
    eventStockService,
    authMiddleware,
    eventAssignmentMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;
    const { requireActiveEventAssignment } = eventAssignmentMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: true }),
        validateQuery(listStockDeliveriesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    period_id: periodId,
                    item_status: itemStatus,
                    from_date: fromDate,
                    to_date: toDate,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                    include_items: includeItems,
                } = req.validatedQuery;

                const enforcedPeriodId =
                    req.auth.user.role === 'SPG' ? req.activeAssignment.period_id : undefined;

                const data = await eventStockService.listDeliveries({
                    page,
                    limit,
                    periodId,
                    itemStatus,
                    fromDate,
                    toDate,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                    enforcedPeriodId,
                    includeItems: includeItems !== 'false',
                });

                return successResponse(res, 200, 'Daftar pengiriman stok event.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: true }),
        validateUuidParam('id', 'pengiriman stok'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const enforcedPeriodId =
                    req.auth.user.role === 'SPG' ? req.activeAssignment.period_id : undefined;

                const delivery = await eventStockService.getDeliveryById(req.params.id, {
                    enforcedPeriodId,
                });

                return successResponse(res, 200, 'Detail pengiriman stok event.', { delivery });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        requireIdempotencyKey({ required: true }),
        express.json({ limit: '64kb' }),
        validate(createStockDeliverySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const outcome = await eventStockService.createDelivery({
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
                    'Pengiriman stok event berhasil dibuat.',
                    outcome.data
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createStockDeliveriesRouter };
