const express = require('express');
const AppError = require('../utils/appError');
const { SUPERADMIN_ONLY_PRODUCT_FIELDS } = require('../services/product.service');
const { mountMediaRoutes } = require('./media.routes');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createProductSchema,
    updateProductSchema,
    listProductsQuerySchema,
    listProductPriceHistoriesQuerySchema,
} = require('../validators/catalog.validator');
const { successResponse } = require('../utils/response');

function parseOptionalBooleanQuery(rawValue) {
    if (rawValue === 'true') return true;
    if (rawValue === 'false') return false;
    return undefined;
}

function rejectAdminMasterFields(req, res, next) {
    if (
        req.auth &&
        req.auth.user &&
        req.auth.user.role === 'ADMIN' &&
        req.body &&
        typeof req.body === 'object' &&
        !Array.isArray(req.body)
    ) {
        const hasForbiddenField = SUPERADMIN_ONLY_PRODUCT_FIELDS.some(
            (field) =>
                Object.prototype.hasOwnProperty.call(req.body, field) &&
                req.body[field] !== undefined
        );
        if (hasForbiddenField) {
            return next(
                new AppError(
                    'Role ADMIN tidak diizinkan mengubah field master produk, harga, atau HPP.',
                    403
                )
            );
        }
    }

    return next();
}

function createProductsRouter({
    productService,
    priceHistoryService,
    mediaService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(listProductsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    product_category_id,
                    is_active,
                    can_sell_individually,
                    is_published,
                    search,
                    sort_by,
                    sort_order,
                } = req.validatedQuery;

                const data = await productService.listProducts({
                    actorRole: req.auth.user.role,
                    page,
                    limit,
                    productCategoryId: product_category_id,
                    isActive: parseOptionalBooleanQuery(is_active),
                    canSellIndividually: parseOptionalBooleanQuery(can_sell_individually),
                    isPublished: parseOptionalBooleanQuery(is_published),
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar produk.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'produk'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const product = await productService.getProductById({
                    actorRole: req.auth.user.role,
                    productId: req.params.id,
                });

                return successResponse(res, 200, 'Detail produk.', { product });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '32kb' }),
        validate(createProductSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const product = await productService.createProduct({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Produk berhasil dibuat.', { product });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'produk'),
        express.json({ limit: '32kb' }),
        rejectAdminMasterFields,
        validate(updateProductSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const product = await productService.updateProduct({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    productId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Produk berhasil diperbarui.', { product });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id/price-histories',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'produk'),
        validateQuery(listProductPriceHistoriesQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, from_date, to_date, sort_order } = req.validatedQuery;
                const data = await priceHistoryService.listProductPriceHistories({
                    actorRole: req.auth.user.role,
                    productId: req.params.id,
                    page,
                    limit,
                    fromDate: from_date,
                    toDate: to_date,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Riwayat harga produk.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    if (mediaService) {
        mountMediaRoutes(router, {
            parentType: 'PRODUCT',
            parentLabel: 'produk',
            mediaService,
            authMiddleware,
        });
    }

    return router;
}

module.exports = { createProductsRouter };
