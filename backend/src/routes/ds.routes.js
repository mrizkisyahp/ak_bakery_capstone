const express = require('express');
const { validateQuery } = require('../middlewares/validate.middleware');
const {
    dsSalesItemsQuerySchema,
    dsDailyStocksQuerySchema,
    dsExpensesQuerySchema,
    dsCatalogQuerySchema,
} = require('../validators/ds.validator');
const { successResponse } = require('../utils/response');

function createDsRouter({ dsDatasetService, serviceAuthMiddleware, dsReadRateLimiter }) {
    const router = express.Router();
    const { requireServiceCredential } = serviceAuthMiddleware;

    router.get(
        '/sales-items',
        dsReadRateLimiter,
        requireServiceCredential({ scope: 'DS_READ' }),
        validateQuery(dsSalesItemsQuerySchema),
        async (req, res, next) => {
            try {
                const data = await dsDatasetService.getSalesItemsDataset(req.validatedQuery);
                return successResponse(res, 200, 'Dataset item penjualan Data Science.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/daily-stocks',
        dsReadRateLimiter,
        requireServiceCredential({ scope: 'DS_READ' }),
        validateQuery(dsDailyStocksQuerySchema),
        async (req, res, next) => {
            try {
                const data = await dsDatasetService.getDailyStocksDataset(req.validatedQuery);
                return successResponse(res, 200, 'Dataset stok harian event Data Science.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/expenses',
        dsReadRateLimiter,
        requireServiceCredential({ scope: 'DS_READ' }),
        validateQuery(dsExpensesQuerySchema),
        async (req, res, next) => {
            try {
                const data = await dsDatasetService.getExpensesDataset(req.validatedQuery);
                return successResponse(res, 200, 'Dataset pengeluaran Data Science.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/catalog',
        dsReadRateLimiter,
        requireServiceCredential({ scope: 'DS_READ' }),
        validateQuery(dsCatalogQuerySchema),
        async (req, res, next) => {
            try {
                const data = await dsDatasetService.getCatalogDataset(req.validatedQuery);
                return successResponse(res, 200, 'Dataset referensi katalog Data Science.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createDsRouter };
