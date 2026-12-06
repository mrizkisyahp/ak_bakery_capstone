const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery } = validate;
const {
    sendPublicChatMessageSchema,
    listPublicChatMessagesQuerySchema,
    validateRequestKeyValue,
} = require('../validators/chat.validator');
const AppError = require('../utils/appError');
const { parseCookie, getSessionCookieOptions } = require('../utils/cookie.util');
const { successResponse } = require('../utils/response');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function resolveRequestKey(req) {
    const hasBodyKey = req.body.request_key !== undefined;
    const rawHeaderKey = req.get('idempotency-key');
    const hasHeaderKey = rawHeaderKey !== undefined;

    let bodyKey = null;
    if (hasBodyKey) {
        bodyKey = validateRequestKeyValue(req.body.request_key, 'request_key');
    }

    let headerKey = null;
    if (hasHeaderKey) {
        headerKey = validateRequestKeyValue(rawHeaderKey, 'Header Idempotency-Key');
    }

    if (bodyKey && headerKey && bodyKey !== headerKey) {
        throw new AppError('request_key pada body dan header Idempotency-Key tidak cocok.', 400);
    }

    const resolved = bodyKey || headerKey;
    if (!resolved) {
        throw new AppError(
            'request_key wajib diisi melalui body.request_key atau header Idempotency-Key.',
            400
        );
    }

    return resolved;
}

function createPublicChatRouter({
    chatService,
    authConfig,
    aiConfig,
    originCheck,
    publicChatRateLimiter,
    publicChatReadRateLimiter,
}) {
    const router = express.Router();

    router.get(
        '/messages',
        publicChatReadRateLimiter,
        validateQuery(listPublicChatMessagesQuerySchema),
        async (req, res, next) => {
            try {
                const rawToken = parseCookie(req.headers.cookie, aiConfig.chatCookieName);
                const { page, limit, sort_order: sortOrder } = req.validatedQuery;

                const result = await chatService.listPublicMessages({
                    rawToken,
                    page,
                    limit,
                    sortOrder: sortOrder.toUpperCase(),
                });

                if (result.cookieInvalid) {
                    res.clearCookie(aiConfig.chatCookieName, getSessionCookieOptions(authConfig));
                }

                return successResponse(res, 200, 'Riwayat percakapan chatbot.', {
                    session: result.session,
                    messages: result.messages,
                    pagination: result.pagination,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/messages',
        originCheck,
        publicChatRateLimiter,
        requireJsonContentType,
        express.json({ limit: '16kb' }),
        validate(sendPublicChatMessageSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const requestKey = resolveRequestKey(req);
                const rawToken = parseCookie(req.headers.cookie, aiConfig.chatCookieName);

                const result = await chatService.sendPublicMessage({
                    rawToken,
                    message: req.body.message,
                    requestKey,
                });

                if (result.setCookieToken) {
                    res.cookie(
                        aiConfig.chatCookieName,
                        result.setCookieToken,
                        getSessionCookieOptions(authConfig, {
                            maxAgeMs: aiConfig.chatSessionTtlMs,
                        })
                    );
                }

                const payload = {
                    session: result.session,
                    request: result.request,
                    user_message: result.userMessage,
                    assistant_message: result.assistantMessage,
                    idempotent_replay: Boolean(result.idempotentReplay),
                };

                if (result.ok) {
                    return successResponse(
                        res,
                        result.httpStatus,
                        result.idempotentReplay
                            ? 'Respons chatbot (replay idempotent).'
                            : 'Pesan chatbot berhasil diproses.',
                        payload
                    );
                }

                return res.status(result.httpStatus).json({
                    status: 'error',
                    message: result.publicMessage,
                    data: payload,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createPublicChatRouter,
};
