const express = require('express');
const { validateQuery } = require('../middlewares/validate.middleware');
const { listPublicFaqsQuerySchema } = require('../validators/faq.validator');
const { successResponse } = require('../utils/response');

function createPublicFaqsRouter({ faqService, publicContentReadRateLimiter }) {
    const router = express.Router();

    router.get(
        '/',
        publicContentReadRateLimiter,
        validateQuery(listPublicFaqsQuerySchema),
        async (req, res, next) => {
            try {
                const { limit } = req.validatedQuery;
                const data = await faqService.listPublicFaqs({ limit });
                return successResponse(res, 200, 'Daftar FAQ publik.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createPublicFaqsRouter,
};
