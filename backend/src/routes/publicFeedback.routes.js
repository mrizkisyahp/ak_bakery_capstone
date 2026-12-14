const express = require('express');
const AppError = require('../utils/appError');
const validate = require('../middlewares/validate.middleware');
const { validateQuery } = validate;
const {
    emptyQuerySchema,
    submitPublicFeedbackSchema,
    listPublicFeedbacksQuerySchema,
} = require('../validators/feedback.validator');
const { validateWebsiteSettingKey } = require('../validators/websiteSetting.validator');
const { successResponse } = require('../utils/response');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function createPublicFeedbackRouter({
    feedbackService,
    websiteSettingService,
    authMiddleware,
    originCheck,
    publicFeedbackRateLimiter,
    publicFeedbackReadRateLimiter,
    publicFeedbackLinkReadRateLimiter,
}) {
    const router = express.Router();
    const { noStoreAuthHeaders } = authMiddleware;

    router.get(
        '/feedback-links/:code',
        publicFeedbackLinkReadRateLimiter,
        noStoreAuthHeaders,
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const feedbackLink = await feedbackService.getPublicFeedbackLinkByCode(
                    req.params.code
                );
                return successResponse(res, 200, 'Metadata tautan feedback QR.', {
                    feedback_link: feedbackLink,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/feedbacks',
        originCheck,
        requireJsonContentType,
        express.json({ limit: '16kb' }),
        publicFeedbackRateLimiter,
        validate(submitPublicFeedbackSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const feedback = await feedbackService.submitPublicFeedback({
                    publicCode: req.body.public_code,
                    customerName: req.body.customer_name,
                    organization: req.body.organization,
                    rating: req.body.rating,
                    review: req.body.review,
                    sourceText: req.body.source_text,
                });

                return successResponse(
                    res,
                    201,
                    'Terima kasih! Feedback Anda berhasil dikirim dan menunggu moderasi.',
                    { feedback }
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/feedbacks',
        publicFeedbackReadRateLimiter,
        validateQuery(listPublicFeedbacksQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, rating, sort_by: sortBy, sort_order: sortOrder } =
                    req.validatedQuery;

                const data = await feedbackService.listPublicFeedbacks({
                    page,
                    limit,
                    rating,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar ulasan pelanggan terpublikasi.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/website-settings',
        publicFeedbackReadRateLimiter,
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const data = await websiteSettingService.listPublicSettings();
                return successResponse(res, 200, 'Pengaturan publik website.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/website-settings/:key',
        publicFeedbackReadRateLimiter,
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const key = validateWebsiteSettingKey(req.params.key);
                const setting = await websiteSettingService.getPublicSettingByKey(key);
                return successResponse(res, 200, 'Detail pengaturan publik website.', {
                    setting,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createPublicFeedbackRouter };
