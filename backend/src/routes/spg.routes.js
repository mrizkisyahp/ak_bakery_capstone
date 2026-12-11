const express = require('express');
const { validateQuery, emptyQuerySchema } = require('../middlewares/validate.middleware');
const { listSpgAssignmentsQuerySchema } = require('../validators/event.validator');
const { successResponse } = require('../utils/response');

function createSpgRouter({
    eventAssignmentService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/assignments',
        requireAuth(),
        requireRole('SPG'),
        validateQuery(listSpgAssignmentsQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, status, sort_order: sortOrder } = req.validatedQuery;
                const data = await eventAssignmentService.listAssignmentsForSpg({
                    userId: req.auth.user.id,
                    page,
                    limit,
                    status,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar penugasan event SPG.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/active-assignment',
        requireAuth(),
        requireRole('SPG'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const assignment = await eventAssignmentService.getActiveAssignmentForSpg(
                    req.auth.user.id
                );

                return successResponse(res, 200, 'Status penugasan aktif SPG.', {
                    has_active_assignment: Boolean(assignment),
                    assignment,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createSpgRouter };