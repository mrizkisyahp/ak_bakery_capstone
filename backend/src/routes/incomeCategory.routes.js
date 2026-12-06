const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    createIncomeCategorySchema,
    updateIncomeCategorySchema,
    listIncomeCategoriesQuerySchema,
} = require('../validators/finance.validator');
const { successResponse } = require('../utils/response');

function createIncomeCategoriesRouter({
    financeCategoryService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(listIncomeCategoriesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    is_active: rawIsActive,
                    income_class: incomeClass,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await financeCategoryService.listIncomeCategories({
                    page,
                    limit,
                    isActive,
                    incomeClass,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar kategori pemasukan.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kategori pemasukan'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const incomeCategory = await financeCategoryService.getIncomeCategoryById(
                    req.params.id
                );
                return successResponse(res, 200, 'Detail kategori pemasukan.', {
                    income_category: incomeCategory,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '16kb' }),
        validate(createIncomeCategorySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const incomeCategory = await financeCategoryService.createIncomeCategory({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Kategori pemasukan berhasil dibuat.', {
                    income_category: incomeCategory,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kategori pemasukan'),
        express.json({ limit: '16kb' }),
        validate(updateIncomeCategorySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const incomeCategory = await financeCategoryService.updateIncomeCategory({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    categoryId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Kategori pemasukan berhasil diperbarui.', {
                    income_category: incomeCategory,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createIncomeCategoriesRouter };
