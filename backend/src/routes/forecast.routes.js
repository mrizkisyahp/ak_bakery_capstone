const express = require('express');
const AppError = require('../utils/appError');
const validate = require('../middlewares/validate.middleware');
const { demandForecastBodySchema } = require('../validators/ds.validator');
const { successResponse } = require('../utils/response');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function createForecastsRouter({ dsForecastClient, authMiddleware, originCheck }) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.post(
        '/demand',
        requireAuth(),
        requireRole('SUPERADMIN'),
        requireJsonContentType,
        express.json({ limit: '16kb' }),
        validate(demandForecastBodySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const forecast = await dsForecastClient.requestDemandForecast(req.body);
                return successResponse(
                    res,
                    200,
                    'Prediksi permintaan produk berhasil diambil.',
                    forecast
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createForecastsRouter };
