const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createProductCategorySchema,
    updateProductCategorySchema,
    listProductCategoriesQuerySchema,
} = require('../validators/catalog.validator');
const { successResponse } = require('../utils/response');

function createProductCategoriesRouter({
    productCategoryService,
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
        validateQuery(listProductCategoriesQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, is_active: rawIsActive, search, sort_by, sort_order } =
                    req.validatedQuery;
                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await productCategoryService.listCategories({
                    page,
                    limit,
                    isActive,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar kategori produk.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'kategori produk'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const category = await productCategoryService.getCategoryById(req.params.id);
                return successResponse(res, 200, 'Detail kategori produk.', { category });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '10kb' }),
        validate(createProductCategorySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const category = await productCategoryService.createCategory({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Kategori produk berhasil dibuat.', { category });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kategori produk'),
        express.json({ limit: '10kb' }),
        validate(updateProductCategorySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const category = await productCategoryService.updateCategory({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    categoryId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Kategori produk berhasil diperbarui.', { category });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.delete(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kategori produk'),
        async (req, res, next) => {
            try {
                const result = await productCategoryService.deleteCategory({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    categoryId: req.params.id,
                });

                return successResponse(res, 200, 'Kategori produk berhasil dihapus.', result);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createProductCategoriesRouter };
