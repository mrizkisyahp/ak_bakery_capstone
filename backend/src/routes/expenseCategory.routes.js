const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    createExpenseCategorySchema,
    updateExpenseCategorySchema,
    listExpenseCategoriesQuerySchema,
} = require('../validators/finance.validator');
const { successResponse } = require('../utils/response');

function createExpenseCategoriesRouter({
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
        validateQuery(listExpenseCategoriesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    is_active: rawIsActive,
                    report_treatment: reportTreatment,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await financeCategoryService.listExpenseCategories({
                    page,
                    limit,
                    isActive,
                    reportTreatment,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar kategori pengeluaran.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kategori pengeluaran'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const expenseCategory = await financeCategoryService.getExpenseCategoryById(
                    req.params.id
                );
                return successResponse(res, 200, 'Detail kategori pengeluaran.', {
                    expense_category: expenseCategory,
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
        validate(createExpenseCategorySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const expenseCategory = await financeCategoryService.createExpenseCategory({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Kategori pengeluaran berhasil dibuat.', {
                    expense_category: expenseCategory,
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
        validateUuidParam('id', 'kategori pengeluaran'),
        express.json({ limit: '16kb' }),
        validate(updateExpenseCategorySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const expenseCategory = await financeCategoryService.updateExpenseCategory({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    categoryId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Kategori pengeluaran berhasil diperbarui.', {
                    expense_category: expenseCategory,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createExpenseCategoriesRouter };
