const express = require('express');
const AppError = require('../utils/appError');
const { SUPERADMIN_ONLY_EVENT_FIELDS } = require('../services/event.service');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createEventSchema,
    updateEventSchema,
    deleteEventSchema,
    listEventsQuerySchema,
} = require('../validators/event.validator');
const { successResponse } = require('../utils/response');

function parseOptionalBooleanQuery(rawValue) {
    if (rawValue === 'true') return true;
    if (rawValue === 'false') return false;
    return undefined;
}

function rejectAdminEventMasterFields(req, res, next) {
    if (
        req.auth &&
        req.auth.user &&
        req.auth.user.role === 'ADMIN' &&
        req.body &&
        typeof req.body === 'object' &&
        !Array.isArray(req.body)
    ) {
        const hasForbiddenField = SUPERADMIN_ONLY_EVENT_FIELDS.some(
            (field) =>
                Object.prototype.hasOwnProperty.call(req.body, field) &&
                req.body[field] !== undefined
        );
        if (hasForbiddenField) {
            return next(
                new AppError(
                    'Role ADMIN tidak diizinkan mengubah field master atau status operasional event.',
                    403
                )
            );
        }
    }

    return next();
}

function createEventsRouter({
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
        validateQuery(listEventsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    is_active: rawIsActive,
                    is_published: rawIsPublished,
                    search,
                    sort_by,
                    sort_order,
                } = req.validatedQuery;

                const data = await eventService.listEvents({
                    page,
                    limit,
                    isActive: parseOptionalBooleanQuery(rawIsActive),
                    isPublished: parseOptionalBooleanQuery(rawIsPublished),
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar event.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'event'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const event = await eventService.getEventById(req.params.id);
                return successResponse(res, 200, 'Detail event.', { event });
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
        validate(createEventSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const event = await eventService.createEvent({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Event berhasil dibuat.', { event });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN', 'ADMIN'),
        validateUuidParam('id', 'event'),
        express.json({ limit: '16kb' }),
        rejectAdminEventMasterFields,
        validate(updateEventSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const event = await eventService.updateEvent({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    eventId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Event berhasil diperbarui.', { event });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.delete(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'event'),
        express.json({ limit: '16kb' }),
        validate(deleteEventSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await eventService.deleteEvent({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    eventId: req.params.id,
                    reason: req.body.reason,
                });

                return successResponse(res, 200, 'Event berhasil dihapus permanen.', result);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createEventsRouter };