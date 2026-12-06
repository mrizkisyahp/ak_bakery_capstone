const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const { requireIdempotencyKey } = require('../middlewares/idempotency.middleware');
const {
    emptyQuerySchema,
    createIncomeSchema,
    updateIncomeSchema,
    voidIncomeSchema,
    listIncomesQuerySchema,
} = require('../validators/finance.validator');
const { successResponse } = require('../utils/response');

function createIncomesRouter({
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
        validate(createIncomeSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const outcome = await financeService.createIncome({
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
                    'Pemasukan berhasil dicatat.',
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
        validateQuery(listIncomesQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    category_id: categoryId,
                    income_class: incomeClass,
                    payment_method: paymentMethod,
                    status,
                    from_date: fromDate,
                    to_date: toDate,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await financeService.listIncomes({
                    page,
                    limit,
                    categoryId,
                    incomeClass,
                    paymentMethod,
                    status,
                    fromDate,
                    toDate,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar pemasukan berhasil dimuat.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pemasukan'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const income = await financeService.getIncomeById(req.params.id);
                return successResponse(res, 200, 'Detail pemasukan.', { income });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pemasukan'),
        express.json({ limit: '32kb' }),
        validate(updateIncomeSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const income = await financeService.updateIncome({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    incomeId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Pemasukan berhasil dikoreksi.', { income });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/void',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'pemasukan'),
        express.json({ limit: '16kb' }),
        validate(voidIncomeSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const income = await financeService.voidIncome({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    incomeId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Pemasukan berhasil di-VOID.', { income });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createIncomesRouter };
