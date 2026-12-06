const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    createFaqSchema,
    updateFaqSchema,
    deleteFaqQuerySchema,
    listFaqsQuerySchema,
} = require('../validators/faq.validator');
const { successResponse } = require('../utils/response');

function createFaqsRouter({
    faqService,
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
        validateQuery(listFaqsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    is_active: rawIsActive,
                    sync_status: syncStatus,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await faqService.listFaqs({
                    page,
                    limit,
                    isActive,
                    syncStatus,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar FAQ chatbot.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'FAQ'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const faq = await faqService.getFaqById(req.params.id);
                return successResponse(res, 200, 'Detail FAQ chatbot.', { faq });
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
        validate(createFaqSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await faqService.createFaq({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'FAQ chatbot berhasil dibuat.', result);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'FAQ'),
        express.json({ limit: '32kb' }),
        validate(updateFaqSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await faqService.updateFaq({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    faqId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'FAQ chatbot berhasil diperbarui.', result);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.delete(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'FAQ'),
        validateQuery(deleteFaqQuerySchema),
        async (req, res, next) => {
            try {
                const result = await faqService.deleteFaq({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    faqId: req.params.id,
                    expectedVersion: req.validatedQuery.version,
                });

                return successResponse(res, 200, 'FAQ chatbot berhasil dihapus.', result);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createFaqsRouter };
