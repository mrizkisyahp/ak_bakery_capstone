const express = require('express');
const { validateQuery } = require('../middlewares/validate.middleware');
const {
    financialSummaryQuerySchema,
    salesBreakdownQuerySchema,
    productSalesQuerySchema,
    eventStockUtilizationQuerySchema,
} = require('../validators/report.validator');
const { successResponse } = require('../utils/response');

function createReportsRouter({
    reportService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/financial-summary',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(financialSummaryQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    from_date: fromDate,
                    to_date: toDate,
                    channel_id: channelId,
                    channel_kind: channelKind,
                    partner_id: partnerId,
                    branch_id: branchId,
                    event_id: eventId,
                    period_id: periodId,
                } = req.validatedQuery;

                const data = await reportService.getFinancialSummary({
                    fromDate,
                    toDate,
                    channelId,
                    channelKind,
                    partnerId,
                    branchId,
                    eventId,
                    periodId,
                });

                return successResponse(res, 200, 'Ringkasan laporan keuangan owner.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/sales-breakdown',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(salesBreakdownQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    from_date: fromDate,
                    to_date: toDate,
                    channel_id: channelId,
                    channel_kind: channelKind,
                    partner_id: partnerId,
                    branch_id: branchId,
                    event_id: eventId,
                    period_id: periodId,
                    payment_method: paymentMethod,
                } = req.validatedQuery;

                const data = await reportService.getSalesBreakdown({
                    fromDate,
                    toDate,
                    channelId,
                    channelKind,
                    partnerId,
                    branchId,
                    eventId,
                    periodId,
                    paymentMethod,
                });

                return successResponse(res, 200, 'Breakdown penjualan owner.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/product-sales',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(productSalesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    from_date: fromDate,
                    to_date: toDate,
                    channel_id: channelId,
                    channel_kind: channelKind,
                    partner_id: partnerId,
                    branch_id: branchId,
                    event_id: eventId,
                    period_id: periodId,
                    payment_method: paymentMethod,
                    product_id: productId,
                    category_id: categoryId,
                    snackbox_id: snackboxId,
                    page,
                    limit,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await reportService.getProductSales({
                    fromDate,
                    toDate,
                    channelId,
                    channelKind,
                    partnerId,
                    branchId,
                    eventId,
                    periodId,
                    paymentMethod,
                    productId,
                    categoryId,
                    snackboxId,
                    page,
                    limit,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Laporan penjualan produk & snackbox.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/event-stock-utilization',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(eventStockUtilizationQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    from_date: fromDate,
                    to_date: toDate,
                    event_id: eventId,
                    period_id: periodId,
                    product_id: productId,
                    category_id: categoryId,
                    page,
                    limit,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await reportService.getEventStockUtilization({
                    fromDate,
                    toDate,
                    eventId,
                    periodId,
                    productId,
                    categoryId,
                    page,
                    limit,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Laporan utilisasi stok event harian.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createReportsRouter,
};
