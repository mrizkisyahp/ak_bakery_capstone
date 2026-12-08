const express = require('express');
const Joi = require('joi');
const validate = require('../middlewares/validate.middleware');
const { requireCronSecret, prepareProcessBody } = require('./internalSyncJob.routes');
const { successResponse } = require('../utils/response');

const pruneIdempotencySchema = Joi.object({
    retention_days: Joi.number()
        .integer()
        .min(1)
        .max(3650)
        .strict()
        .optional()
        .messages({
            'number.base': 'retention_days wajib berupa bilangan bulat.',
            'number.integer': 'retention_days wajib berupa bilangan bulat.',
            'number.min': 'retention_days minimal 1.',
            'number.max': 'retention_days maksimal 3650.',
        }),
    limit: Joi.number()
        .integer()
        .min(1)
        .max(10000)
        .strict()
        .optional()
        .messages({
            'number.base': 'limit wajib berupa bilangan bulat.',
            'number.integer': 'limit wajib berupa bilangan bulat.',
            'number.min': 'limit minimal 1.',
            'number.max': 'limit maksimal 10000.',
        }),
})
    .unknown(false)
    .messages({
        'object.base': 'Payload pembersihan idempotency harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

function createInternalIdempotencyRouter({ idempotencyService, aiConfig }) {
    const router = express.Router();

    router.post(
        '/prune',
        requireCronSecret(aiConfig, 'pembersihan idempotency'),
        express.json({ limit: '4kb' }),
        prepareProcessBody,
        validate(pruneIdempotencySchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const summary = await idempotencyService.pruneExpiredRecords({
                    retentionDays: req.body.retention_days,
                    limit: req.body.limit,
                });
                return successResponse(res, 200, 'Pembersihan record idempotency selesai.', summary);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createInternalIdempotencyRouter,
    pruneIdempotencySchema,
};
