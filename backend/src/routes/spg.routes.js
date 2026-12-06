const express = require('express');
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
        '/active-assignment',
        requireAuth(),
        requireRole('SPG'),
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