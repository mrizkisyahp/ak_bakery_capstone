const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createEventPeriodSchema,
    updateEventPeriodSchema,
    deleteEventPeriodSchema,
    listEventPeriodsQuerySchema,
} = require('../validators/event.validator');
const { successResponse } = require('../utils/response');

function createEventPeriodsRouter({
    eventService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateQuery(listEventPeriodsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    event_id: eventId,
                    active_only: rawActiveOnly,
                    search,
                    sort_by,
                    sort_order,
                } = req.validatedQuery;

                const activeOnly =
                    rawActiveOnly === 'true'
                        ? true
                        : rawActiveOnly === 'false'
                          ? false
                          : undefined;

                const data = await eventService.listPeriods({
                    page,
                    limit,
                    eventId,
                    activeOnly,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar periode event.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'periode event'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const period = await eventService.getPeriodById(req.params.id);
                return successResponse(res, 200, 'Detail periode event.', { period });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '16kb' }),
        validate(createEventPeriodSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const period = await eventService.createPeriod({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Periode event berhasil dibuat.', { period });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'periode event'),
        express.json({ limit: '16kb' }),
        validate(updateEventPeriodSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const period = await eventService.updatePeriod({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    periodId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Periode event berhasil diperbarui.', { period });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id/delete-impact',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'periode event'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const impact = await eventService.getPeriodDeleteImpact(req.params.id);
                return successResponse(
                    res,
                    200,
                    'Ringkasan dampak penghapusan periode event.',
                    impact
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.delete(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'periode event'),
        express.json({ limit: '16kb' }),
        validate(deleteEventPeriodSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await eventService.deletePeriod({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    periodId: req.params.id,
                    reason: req.body.reason,
                    cascade: req.body.cascade,
                });

                return successResponse(
                    res,
                    200,
                    'Periode event beserta data turunannya berhasil dihapus permanen.',
                    result
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createEventPeriodsRouter };