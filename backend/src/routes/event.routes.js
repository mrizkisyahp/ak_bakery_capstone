const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    createEventSchema,
    updateEventSchema,
    listEventsQuerySchema,
} = require('../validators/event.validator');
const { successResponse } = require('../utils/response');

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
        requireRole('SUPERADMIN'),
        validateQuery(listEventsQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, is_active: rawIsActive, search, sort_by, sort_order } =
                    req.validatedQuery;

                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await eventService.listEvents({
                    page,
                    limit,
                    isActive,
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
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'event'),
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
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'event'),
        express.json({ limit: '16kb' }),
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

    return router;
}

module.exports = { createEventsRouter };