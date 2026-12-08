const crypto = require('node:crypto');
const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { processSyncJobsSchema } = require('../validators/faq.validator');
const AppError = require('../utils/appError');
const { successResponse } = require('../utils/response');

function sha256Digest(value) {
    return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

function requireCronSecret(aiConfig, resourceLabel = 'sync_jobs') {
    return function verifyCronSecret(req, res, next) {
        if (!aiConfig || !aiConfig.cronSecret) {
            return next(new AppError(`Cron secret ${resourceLabel} belum dikonfigurasi.`, 503));
        }
        const provided = req.get('x-cron-secret');
        if (typeof provided !== 'string' || !provided) {
            return next(new AppError('Cron secret tidak valid.', 401));
        }
        const expectedBuf = sha256Digest(aiConfig.cronSecret);
        const providedBuf = sha256Digest(provided);
        if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) {
            return next(new AppError('Cron secret tidak valid.', 401));
        }
        return next();
    };
}

function prepareProcessBody(req, res, next) {
    const contentType = req.headers['content-type'];
    if (contentType && !req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    if (req.body === undefined) {
        req.body = {};
    }
    return next();
}

function createInternalSyncJobsRouter({ syncJobService, aiConfig }) {
    const router = express.Router();

    router.post(
        '/process',
        requireCronSecret(aiConfig),
        express.json({ limit: '4kb' }),
        prepareProcessBody,
        validate(processSyncJobsSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const summary = await syncJobService.processDueJobs({
                    limit: req.body.limit,
                });

                return successResponse(res, 200, 'Pemrosesan antrean sync_jobs selesai.', summary);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createInternalSyncJobsRouter,
    requireCronSecret,
    prepareProcessBody,
};
