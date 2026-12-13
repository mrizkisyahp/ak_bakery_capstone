const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createEventAssignmentSchema,
    updateEventAssignmentSchema,
    revokeEventAssignmentSchema,
    listEventAssignmentsQuerySchema,
} = require('../validators/event.validator');
const { successResponse } = require('../utils/response');

function createEventAssignmentsRouter({
    eventAssignmentService,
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
        validateQuery(listEventAssignmentsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    period_id: periodId,
                    user_id: userId,
                    include_revoked: rawIncludeRevoked,
                    active_only: rawActiveOnly,
                    include_summary: rawIncludeSummary,
                    sort_by,
                    sort_order,
                } = req.validatedQuery;

                const includeRevoked = rawIncludeRevoked === 'true';
                const includeSummary = rawIncludeSummary === 'true';
                const activeOnly =
                    rawActiveOnly === 'true'
                        ? true
                        : rawActiveOnly === 'false'
                          ? false
                          : undefined;

                const data = await eventAssignmentService.listAssignments({
                    page,
                    limit,
                    periodId,
                    userId,
                    includeRevoked,
                    activeOnly,
                    includeSummary,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar penugasan event.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'penugasan event'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const assignment = await eventAssignmentService.getAssignmentById(req.params.id);
                return successResponse(res, 200, 'Detail penugasan event.', { assignment });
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
        validate(createEventAssignmentSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const assignment = await eventAssignmentService.createAssignment({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Penugasan event berhasil dibuat.', { assignment });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'penugasan event'),
        express.json({ limit: '16kb' }),
        validate(updateEventAssignmentSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const assignment = await eventAssignmentService.updateAssignment({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    assignmentId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Penugasan event berhasil diperbarui.', {
                    assignment,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/revoke',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'penugasan event'),
        express.json({ limit: '10kb' }),
        validate(revokeEventAssignmentSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const assignment = await eventAssignmentService.revokeAssignment({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    assignmentId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Penugasan event berhasil dicabut.', {
                    assignment,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createEventAssignmentsRouter };