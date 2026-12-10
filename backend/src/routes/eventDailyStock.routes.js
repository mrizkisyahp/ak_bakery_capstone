const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    correctDailyStockSchema,
    listDailyStocksQuerySchema,
    listStockHistoryQuerySchema,
} = require('../validators/stock.validator');
const { successResponse } = require('../utils/response');

function createEventDailyStocksRouter({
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
        validateQuery(listDailyStocksQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    period_id: periodId,
                    product_id: productId,
                    stock_date: stockDate,
                    from_date: fromDate,
                    to_date: toDate,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const enforcedPeriodId =
                    req.auth.user.role === 'SPG' ? req.activeAssignment.period_id : undefined;

                const data = await eventStockService.listDailyStocks({
                    page,
                    limit,
                    periodId,
                    productId,
                    stockDate,
                    fromDate,
                    toDate,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                    enforcedPeriodId,
                });

                return successResponse(res, 200, 'Daftar stok harian event.', data);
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
        validateUuidParam('id', 'stok harian event'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const enforcedPeriodId =
                    req.auth.user.role === 'SPG' ? req.activeAssignment.period_id : undefined;

                const dailyStock = await eventStockService.getDailyStockById(req.params.id, {
                    enforcedPeriodId,
                });

                return successResponse(res, 200, 'Detail stok harian event.', {
                    daily_stock: dailyStock,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id/history',
        requireAuth(),
        requireRole('SUPERADMIN', 'SPG'),
        requireActiveEventAssignment({ allowSuperadminBypass: true }),
        validateUuidParam('id', 'stok harian event'),
        validateQuery(listStockHistoryQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, sort_order: sortOrder } = req.validatedQuery;
                const enforcedPeriodId =
                    req.auth.user.role === 'SPG' ? req.activeAssignment.period_id : undefined;
                const data = await eventStockService.listStockHistory({
                    dailyStockId: req.params.id,
                    page,
                    limit,
                    sortOrder: sortOrder.toUpperCase(),
                    enforcedPeriodId,
                    actorRole: req.auth.user.role,
                    actorId: req.auth.user.id,
                });

                return successResponse(res, 200, 'Riwayat mutasi stok harian event.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/correct',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'stok harian event'),
        express.json({ limit: '16kb' }),
        validate(correctDailyStockSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const dailyStock = await eventStockService.correctDailyStock({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    dailyStockId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Stok harian event berhasil dikoreksi.', {
                    daily_stock: dailyStock,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createEventDailyStocksRouter };
