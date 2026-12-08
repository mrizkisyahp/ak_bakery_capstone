const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const { requireIdempotencyKey } = require('../middlewares/idempotency.middleware');
const {
    emptyQuerySchema,
    createExpenseSchema,
    updateExpenseSchema,
    voidExpenseSchema,
    listExpensesQuerySchema,
} = require('../validators/finance.validator');
const { successResponse } = require('../utils/response');

function createExpensesRouter({
    financeService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        requireIdempotencyKey({ required: true }),
        express.json({ limit: '32kb' }),
        validate(createExpenseSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const outcome = await financeService.createExpense({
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
                    'Pengeluaran berhasil dicatat.',
                    outcome.data
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(listExpensesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    category_id: categoryId,
                    report_treatment: reportTreatment,
                    scope,
                    period_id: periodId,
                    event_id: eventId,
                    branch_id: branchId,
                    partner_id: partnerId,
                    payment_method: paymentMethod,
                    status,
                    from_date: fromDate,
                    to_date: toDate,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await financeService.listExpenses({
                    page,
                    limit,
                    categoryId,
                    reportTreatment,
                    scope,
                    periodId,
                    eventId,
                    branchId,
                    partnerId,
                    paymentMethod,
                    status,
                    fromDate,
                    toDate,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar pengeluaran berhasil dimuat.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pengeluaran'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const expense = await financeService.getExpenseById(req.params.id);
                return successResponse(res, 200, 'Detail pengeluaran.', { expense });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pengeluaran'),
        express.json({ limit: '32kb' }),
        validate(updateExpenseSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const expense = await financeService.updateExpense({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    expenseId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Pengeluaran berhasil dikoreksi.', { expense });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/void',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pengeluaran'),
        express.json({ limit: '16kb' }),
        validate(voidExpenseSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const expense = await financeService.voidExpense({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    expenseId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Pengeluaran berhasil di-VOID.', { expense });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createExpensesRouter };
