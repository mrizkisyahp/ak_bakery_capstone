const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const { requireIdempotencyKey } = require('../middlewares/idempotency.middleware');
const {
    createPosSaleSchema,
    listPosMyHistoryQuerySchema,
    emptyQuerySchema,
    createManualSaleSchema,
    listSalesQuerySchema,
    updateSaleSchema,
    voidSaleSchema,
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

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        requireIdempotencyKey({ required: true }),
        express.json({ limit: '128kb' }),
        validate(createManualSaleSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const outcome = await saleService.createManualSale({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    idempotencyKey: req.idempotencyKey,
                    data: req.body,
                });

                if (outcome.replayed) {
                    res.set('Idempotency-Replayed', 'true');
                }

                const message =
                    outcome.data?.sale?.entry_mode === 'OWNER_EVENT_BACKFILL'
                        ? 'Backfill penjualan event berhasil dicatat.'
                        : 'Penjualan manual berhasil dicatat.';

                return successResponse(res, outcome.statusCode || 201, message, outcome.data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(listSalesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    channel_id: channelId,
                    channel_kind: channelKind,
                    branch_id: branchId,
                    partner_id: partnerId,
                    period_id: periodId,
                    event_id: eventId,
                    entry_mode: entryMode,
                    status,
                    payment_method: paymentMethod,
                    from_date: fromDate,
                    to_date: toDate,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                    include_items: includeItems,
                } = req.validatedQuery;

                const data = await saleService.listSales({
                    page,
                    limit,
                    channelId,
                    channelKind,
                    branchId,
                    partnerId,
                    periodId,
                    eventId,
                    entryMode,
                    status,
                    paymentMethod,
                    fromDate,
                    toDate,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                    includeItems: includeItems !== 'false',
                });

                return successResponse(res, 200, 'Daftar penjualan berhasil dimuat.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'penjualan'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const sale = await saleService.getSaleById({
                    saleId: req.params.id,
                });

                return successResponse(res, 200, 'Detail penjualan.', { sale });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'penjualan'),
        express.json({ limit: '128kb' }),
        validate(updateSaleSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const sale = await saleService.updateSale({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    saleId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Penjualan berhasil dikoreksi.', { sale });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/void',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'penjualan'),
        express.json({ limit: '16kb' }),
        validate(voidSaleSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const sale = await saleService.voidSale({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    saleId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Penjualan berhasil di-VOID.', { sale });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createSalesRouter };
