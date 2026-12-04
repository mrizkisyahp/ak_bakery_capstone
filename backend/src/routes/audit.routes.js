const express = require('express');
const { validateQuery } = require('../middlewares/validate.middleware');
const { listAuditLogsQuerySchema } = require('../validators/audit.validator');
const { successResponse } = require('../utils/response');

function createAuditRouter({
    auditService,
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
        validateQuery(listAuditLogsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    entity_type,
                    entity_id,
                    actor_id,
                    operation_id,
                    action,
                    from_date,
                    to_date,
                    sort_order,
                } = req.validatedQuery;

                const data = await auditService.listAuditLogs({
                    page,
                    limit,
                    entityType: entity_type,
                    entityId: entity_id,
                    actorId: actor_id,
                    operationId: operation_id,
                    action,
                    fromDate: from_date,
                    toDate: to_date,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar log audit.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createAuditRouter };
