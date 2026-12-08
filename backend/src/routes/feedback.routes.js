const express = require('express');
const AppError = require('../utils/appError');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    listAdminFeedbacksQuerySchema,
    moderateFeedbackSchema,
    deleteFeedbackQuerySchema,
} = require('../validators/feedback.validator');
const { successResponse } = require('../utils/response');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function createFeedbacksRouter({ feedbackService, authMiddleware, originCheck }) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(listAdminFeedbacksQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    publication_status: publicationStatus,
                    period_id: periodId,
                    event_id: eventId,
                    rating,
                    include_deleted: rawIncludeDeleted,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await feedbackService.listFeedbacks({
                    actorRole: req.auth.user.role,
                    page,
                    limit,
                    publicationStatus,
                    periodId,
                    eventId,
                    rating,
                    includeDeleted: rawIncludeDeleted === 'true',
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar feedback pelanggan.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'feedback'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const feedback = await feedbackService.getFeedbackById({
                    actorRole: req.auth.user.role,
                    feedbackId: req.params.id,
                });
                return successResponse(res, 200, 'Detail feedback pelanggan.', { feedback });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id/moderation',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'feedback'),
        requireJsonContentType,
        express.json({ limit: '16kb' }),
        validate(moderateFeedbackSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const feedback = await feedbackService.moderateFeedback({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    feedbackId: req.params.id,
                    data: req.body,
                });
                return successResponse(res, 200, 'Status moderasi feedback berhasil diperbarui.', {
                    feedback,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.delete(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'feedback'),
        validateQuery(deleteFeedbackQuerySchema),
        async (req, res, next) => {
            try {
                const feedback = await feedbackService.softDeleteFeedback({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    feedbackId: req.params.id,
                    expectedVersion: req.validatedQuery.version,
                });
                return successResponse(res, 200, 'Feedback berhasil dihapus.', { feedback });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createFeedbacksRouter };
