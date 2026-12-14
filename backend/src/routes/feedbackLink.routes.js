const express = require('express');
const AppError = require('../utils/appError');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    createFeedbackLinkSchema,
    revokeFeedbackLinkSchema,
    listFeedbackLinksQuerySchema,
} = require('../validators/feedback.validator');
const { successResponse } = require('../utils/response');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function requireOptionalJsonContentType(req, res, next) {
    const hasBody =
        (req.headers['content-length'] && req.headers['content-length'] !== '0') ||
        Boolean(req.headers['transfer-encoding']);
    const contentType = req.get('content-type');
    if ((hasBody || contentType !== undefined) && !req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function createFeedbackLinksRouter({ feedbackService, authMiddleware, originCheck }) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(listFeedbackLinksQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    period_id: periodId,
                    event_id: eventId,
                    is_revoked: rawIsRevoked,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const isRevoked =
                    rawIsRevoked === 'true' ? true : rawIsRevoked === 'false' ? false : undefined;

                const data = await feedbackService.listFeedbackLinks({
                    page,
                    limit,
                    periodId,
                    eventId,
                    isRevoked,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar tautan feedback QR.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'tautan feedback'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const feedbackLink = await feedbackService.getFeedbackLinkById(req.params.id);
                return successResponse(res, 200, 'Detail tautan feedback QR.', {
                    feedback_link: feedbackLink,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(createFeedbackLinkSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const feedbackLink = await feedbackService.createFeedbackLink({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Tautan feedback QR berhasil dibuat.', {
                    feedback_link: feedbackLink,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/revoke',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'tautan feedback'),
        requireOptionalJsonContentType,
        express.json({ limit: '10kb' }),
        validate(revokeFeedbackLinkSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const feedbackLink = await feedbackService.revokeFeedbackLink({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    linkId: req.params.id,
                    reason: req.body?.reason ?? null,
                });

                return successResponse(res, 200, 'Tautan feedback QR berhasil dicabut.', {
                    feedback_link: feedbackLink,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createFeedbackLinksRouter };
