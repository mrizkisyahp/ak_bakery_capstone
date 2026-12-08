const express = require('express');
const { validateQuery } = require('../middlewares/validate.middleware');
const { listPublicEventsQuerySchema } = require('../validators/event.validator');
const { successResponse } = require('../utils/response');

function createPublicEventsRouter({ eventService, publicContentReadRateLimiter }) {
    const router = express.Router();

    router.get(
        '/',
        publicContentReadRateLimiter,
        validateQuery(listPublicEventsQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, status } = req.validatedQuery;
                const data = await eventService.listPublicEvents({ page, limit, status });
                return successResponse(res, 200, 'Daftar event publik.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createPublicEventsRouter,
};
