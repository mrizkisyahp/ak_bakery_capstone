const express = require('express');
const { validateQuery, validateUuidParam, emptyQuerySchema } = require('../middlewares/validate.middleware');
const {
    listPublicProductsQuerySchema,
    listPublicSnackboxesQuerySchema,
    listPublicBestSellersQuerySchema,
    listPublicSnackboxItemsQuerySchema,
} = require('../validators/media.validator');
const { successResponse } = require('../utils/response');

function createPublicCatalogRouter({
    publicCatalogService,
    publicContentReadRateLimiter,
}) {
    const router = express.Router();
    const contentReadLimiter =
        publicContentReadRateLimiter || ((req, res, next) => next());

    router.use(contentReadLimiter);

    router.get('/categories', validateQuery(emptyQuerySchema), async (req, res, next) => {
        try {
            const data = await publicCatalogService.listPublicCategories();
            return successResponse(res, 200, 'Daftar kategori katalog publik.', data);
        } catch (error) {
            return next(error);
        }
    });

    router.get(
        '/products',
        validateQuery(listPublicProductsQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, category_id, search, sort_by, sort_order } =
                    req.validatedQuery;

                const data = await publicCatalogService.listPublicProducts({
                    page,
                    limit,
                    categoryId: category_id,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar produk katalog publik.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/best-sellers',
        validateQuery(listPublicBestSellersQuerySchema),
        async (req, res, next) => {
            try {
                const { limit, window_days } = req.validatedQuery;
                const data = await publicCatalogService.listPublicBestSellers({
                    limit,
                    windowDays: window_days,
                });
                return successResponse(res, 200, 'Daftar produk terlaris katalog publik.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/snackbox-items',
        validateQuery(listPublicSnackboxItemsQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, search, sort_by, sort_order } = req.validatedQuery;
                const data = await publicCatalogService.listPublicSnackboxItems({
                    page,
                    limit,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });
                return successResponse(
                    res,
                    200,
                    'Daftar item isian snackbox katalog publik.',
                    data
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/products/:id',
        validateUuidParam('id', 'produk'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const product = await publicCatalogService.getPublicProductById(req.params.id);
                return successResponse(res, 200, 'Detail produk katalog publik.', { product });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/snackboxes',
        validateQuery(listPublicSnackboxesQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, search, sort_by, sort_order } = req.validatedQuery;

                const data = await publicCatalogService.listPublicSnackboxes({
                    page,
                    limit,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar snackbox katalog publik.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/snackboxes/:id',
        validateUuidParam('id', 'snackbox'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const snackbox = await publicCatalogService.getPublicSnackboxById(req.params.id);
                return successResponse(res, 200, 'Detail snackbox katalog publik.', { snackbox });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createPublicCatalogRouter };
