const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    listChatSessionsQuerySchema,
    listOwnerChatMessagesQuerySchema,
    listChatRequestsQuerySchema,
    retentionCleanupSchema,
} = require('../validators/chat.validator');
const { prepareProcessBody } = require('./internalSyncJob.routes');
const { successResponse } = require('../utils/response');

function createChatSessionsRouter({
    chatService,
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
        validateQuery(listChatSessionsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    include_expired: includeExpired,
                    has_failed_request: hasFailedRequest,
                    created_from: createdFrom,
                    created_to: createdTo,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await chatService.listChatSessions({
                    page,
                    limit,
                    includeExpired,
                    hasFailedRequest,
                    createdFrom,
                    createdTo,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar sesi chatbot.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/retention/cleanup',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '4kb' }),
        prepareProcessBody,
        validate(retentionCleanupSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const summary = await chatService.runRetentionCleanupAsOwner({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                });

                return successResponse(res, 200, 'Pembersihan retensi chat selesai.', summary);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'sesi chat'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const session = await chatService.getChatSessionById(req.params.id);
                return successResponse(res, 200, 'Detail sesi chatbot.', { session });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id/messages',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'sesi chat'),
        validateQuery(listOwnerChatMessagesQuerySchema),
        async (req, res, next) => {
            try {
                const { page, limit, role, sort_order: sortOrder } = req.validatedQuery;

                const data = await chatService.listChatSessionMessages({
                    sessionId: req.params.id,
                    page,
                    limit,
                    role,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Riwayat pesan sesi chatbot.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

function createChatRequestsRouter({
    chatService,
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
        validateQuery(listChatRequestsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    session_id: sessionId,
                    status,
                    error_code: errorCode,
                    created_from: createdFrom,
                    created_to: createdTo,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await chatService.listChatRequests({
                    page,
                    limit,
                    sessionId,
                    status,
                    errorCode,
                    createdFrom,
                    createdTo,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar permintaan chatbot.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createChatSessionsRouter,
    createChatRequestsRouter,
};
