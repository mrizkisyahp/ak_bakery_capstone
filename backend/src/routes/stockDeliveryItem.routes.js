const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    confirmDeliveryItemSchema,
    reportDiscrepancySchema,
    reviseDeliveryItemSchema,
    cancelDeliveryItemSchema,
    rescheduleDeliveryItemSchema,
} = require('../validators/stock.validator');
const { successResponse } = require('../utils/response');

function createStockDeliveryItemsRouter({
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
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: true }),
        validateUuidParam('id', 'item pengiriman stok'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const enforcedPeriodId =
                    req.auth.user.role === 'SPG' ? req.activeAssignment.period_id : undefined;

                const deliveryItem = await eventStockService.getDeliveryItemById(req.params.id, {
                    enforcedPeriodId,
                });

                return successResponse(res, 200, 'Detail item pengiriman stok.', {
                    delivery_item: deliveryItem,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/confirm',
        requireAuth(),
        requireRole('SUPERADMIN', 'SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: true }),
        validateUuidParam('id', 'item pengiriman stok'),
        express.json({ limit: '16kb' }),
        validate(confirmDeliveryItemSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const deliveryItem = await eventStockService.confirmDeliveryItem({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    itemId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Penerimaan item pengiriman stok berhasil dikonfirmasi.', {
                    delivery_item: deliveryItem,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/report-discrepancy',
        requireAuth(),
        requireRole('SUPERADMIN', 'SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: true }),
        validateUuidParam('id', 'item pengiriman stok'),
        express.json({ limit: '16kb' }),
        validate(reportDiscrepancySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const deliveryItem = await eventStockService.reportDeliveryItemDiscrepancy({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    itemId: req.params.id,
                    data: req.body,
                });

                return successResponse(
                    res,
                    200,
                    'Ketidaksesuaian jumlah pengiriman berhasil dilaporkan untuk tinjauan owner.',
                    { delivery_item: deliveryItem }
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/revise',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'item pengiriman stok'),
        express.json({ limit: '16kb' }),
        validate(reviseDeliveryItemSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const deliveryItem = await eventStockService.reviseDeliveryItem({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    itemId: req.params.id,
                    data: req.body,
                });

                return successResponse(
                    res,
                    200,
                    'Item pengiriman berhasil direvisi dan dikembalikan ke IN_TRANSIT.',
                    { delivery_item: deliveryItem }
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/cancel',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'item pengiriman stok'),
        express.json({ limit: '16kb' }),
        validate(cancelDeliveryItemSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const deliveryItem = await eventStockService.cancelDeliveryItem({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    itemId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Item pengiriman pending berhasil dibatalkan.', {
                    delivery_item: deliveryItem,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/reschedule',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'item pengiriman stok'),
        express.json({ limit: '16kb' }),
        validate(rescheduleDeliveryItemSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await eventStockService.rescheduleDeliveryItem({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    itemId: req.params.id,
                    data: req.body,
                });

                return successResponse(
                    res,
                    200,
                    'Tanggal target item pengiriman pending berhasil dipindahkan.',
                    result
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createStockDeliveryItemsRouter };
