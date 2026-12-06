const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    listSyncJobsQuerySchema,
    processSyncJobsSchema,
} = require('../validators/faq.validator');
const AppError = require('../utils/appError');
const { successResponse } = require('../utils/response');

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

function createSyncJobsRouter({
    syncJobService,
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
        validateQuery(listSyncJobsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    entity_type: entityType,
                    entity_id: entityId,
                    operation,
                    status,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await syncJobService.listSyncJobs({
                    page,
                    limit,
                    entityType,
                    entityId,
                    operation,
                    status,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar antrean sync_jobs.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'sync job'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const syncJob = await syncJobService.getSyncJobById(req.params.id);
                return successResponse(res, 200, 'Detail sync job.', { sync_job: syncJob });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/process',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '4kb' }),
        prepareProcessBody,
        validate(processSyncJobsSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const summary = await syncJobService.processDueJobsAsOwner({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    limit: req.body.limit,
                });

                return successResponse(res, 200, 'Pemrosesan sync_jobs selesai.', summary);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/retry',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'sync job'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const syncJob = await syncJobService.retrySyncJob({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    jobId: req.params.id,
                });

                return successResponse(res, 200, 'Retry sync job diproses.', {
                    sync_job: syncJob,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createSyncJobsRouter };
