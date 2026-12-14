const express = require('express');
const { validateQuery, validateUuidParam } = require('../middlewares/validate.middleware');
const {
    financialSummaryQuerySchema,
    salesBreakdownQuerySchema,
    productSalesQuerySchema,
    eventStockUtilizationQuerySchema,
} = require('../validators/report.validator');
const {
    dashboardOverviewQuerySchema,
    dashboardFinanceDrilldownQuerySchema,
    dashboardProductsDrilldownQuerySchema,
    dashboardPriceHistoryQuerySchema,
    dashboardFeedbackDrilldownQuerySchema,
} = require('../validators/dashboardReport.validator');
const { successResponse } = require('../utils/response');

function createReportsRouter({
    reportService,
    dashboardReportService,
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

    if (dashboardReportService) {
        router.get(
            '/dashboard-overview',
            requireAuth(),
            requireRole('SUPERADMIN'),
            validateQuery(dashboardOverviewQuerySchema),
            async (req, res, next) => {
                try {
                    const {
                        period,
                        year,
                        from_date: fromDate,
                        to_date: toDate,
                        trend_granularity: trendGranularity,
                    } = req.validatedQuery;

                    const data = await dashboardReportService.getDashboardOverview({
                        period,
                        year,
                        fromDate,
                        toDate,
                        trendGranularity,
                    });

                    return successResponse(res, 200, 'Ringkasan overall dashboard owner.', data);
                } catch (error) {
                    return next(error);
                }
            }
        );

        router.get(
            '/dashboard-overview/drilldown/finance',
            requireAuth(),
            requireRole('SUPERADMIN'),
            validateQuery(dashboardFinanceDrilldownQuerySchema),
            async (req, res, next) => {
                try {
                    const {
                        period,
                        year,
                        from_date: fromDate,
                        to_date: toDate,
                        section,
                        channel_kind: channelKind,
                        category_id: categoryId,
                        scope_type: scopeType,
                    } = req.validatedQuery;

                    const data = await dashboardReportService.getFinanceDrilldown({
                        period,
                        year,
                        fromDate,
                        toDate,
                        section,
                        channelKind,
                        categoryId,
                        scopeType,
                    });

                    return successResponse(res, 200, 'Detail drill-down keuangan dashboard.', data);
                } catch (error) {
                    return next(error);
                }
            }
        );

        router.get(
            '/dashboard-overview/drilldown/products',
            requireAuth(),
            requireRole('SUPERADMIN'),
            validateQuery(dashboardProductsDrilldownQuerySchema),
            async (req, res, next) => {
                try {
                    const {
                        period,
                        year,
                        from_date: fromDate,
                        to_date: toDate,
                        channel_kind: channelKind,
                        branch_id: branchId,
                        period_id: periodId,
                        channel_name: channelName,
                        category_id: categoryId,
                        limit,
                    } = req.validatedQuery;

                    const data = await dashboardReportService.getProductsDrilldown({
                        period,
                        year,
                        fromDate,
                        toDate,
                        channelKind,
                        branchId,
                        periodId,
                        channelName,
                        categoryId,
                        limit,
                    });

                    return successResponse(res, 200, 'Detail drill-down produk terlaris dashboard.', data);
                } catch (error) {
                    return next(error);
                }
            }
        );

        router.get(
            '/dashboard-overview/drilldown/price-history/:productId',
            requireAuth(),
            requireRole('SUPERADMIN'),
            validateUuidParam('productId', 'produk'),
            validateQuery(dashboardPriceHistoryQuerySchema),
            async (req, res, next) => {
                try {
                    const {
                        period,
                        year,
                        from_date: fromDate,
                        to_date: toDate,
                    } = req.validatedQuery;

                    const data = await dashboardReportService.getProductPriceHistoryDrilldown({
                        productId: req.params.productId,
                        period,
                        year,
                        fromDate,
                        toDate,
                    });

                    return successResponse(res, 200, 'Riwayat perubahan harga & HPP produk.', data);
                } catch (error) {
                    return next(error);
                }
            }
        );

        router.get(
            '/dashboard-overview/drilldown/feedback',
            requireAuth(),
            requireRole('SUPERADMIN'),
            validateQuery(dashboardFeedbackDrilldownQuerySchema),
            async (req, res, next) => {
                try {
                    const {
                        period,
                        year,
                        from_date: fromDate,
                        to_date: toDate,
                        view_mode: viewMode,
                        rating_filter: ratingFilter,
                        source_label: sourceLabel,
                        period_id: periodId,
                        limit,
                    } = req.validatedQuery;

                    const data = await dashboardReportService.getFeedbackDrilldown({
                        period,
                        year,
                        fromDate,
                        toDate,
                        viewMode,
                        ratingFilter,
                        sourceLabel,
                        periodId,
                        limit,
                    });

                    return successResponse(res, 200, 'Detail drill-down ulasan pelanggan dashboard.', data);
                } catch (error) {
                    return next(error);
                }
            }
        );
    }

    return router;
}

module.exports = {
    createReportsRouter,
};
