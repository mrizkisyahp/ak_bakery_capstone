const { randomUUID } = require('node:crypto');
const { createRequestContext, runWithRequestContext } = require('../utils/requestContext.util');
const { defaultLogger, scrubSensitiveString } = require('../utils/logger.util');
const { isValidUuid } = require('../utils/query.util');

const REQUEST_ID_REGEX = /^[A-Za-z0-9._:-]{8,64}$/;

function sanitizeIncomingRequestId(rawHeader) {
    const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (typeof raw !== 'string') {
        return randomUUID();
    }
    const trimmed = raw.trim();
    if (!REQUEST_ID_REGEX.test(trimmed)) {
        return randomUUID();
    }
    return trimmed;
}

function safeDecodePath(rawPath) {
    let current = String(rawPath || '/');
    for (let i = 0; i < 2; i += 1) {
        try {
            const decoded = decodeURIComponent(current);
            if (decoded === current) {
                break;
            }
            current = decoded;
        } catch {
            break;
        }
    }
    return current.replace(/\/+/g, '/') || '/';
}

function resolveSafeRequestPath(req) {
    if (req && req.route && typeof req.route.path === 'string') {
        const routePath = req.route.path;
        if (typeof req.baseUrl === 'string' && req.baseUrl.length > 0) {
            return (
                scrubSensitiveString(
                    `${req.baseUrl}${routePath === '/' ? '' : routePath}`.replace(/\/+/g, '/') || '/',
                    120
                )
            );
        }

        const origPath = String(req.originalUrl || req.url || '').split('?')[0];
        if (origPath) {
            const origSegments = origPath.split('/').filter(Boolean);
            const routeSegments = routePath.split('/').filter(Boolean);
            const prefixCount = Math.max(0, origSegments.length - routeSegments.length);
            const prefix = prefixCount > 0 ? `/${origSegments.slice(0, prefixCount).join('/')}` : '';
            const suffix = routePath === '/' && prefix ? '' : routePath;
            return scrubSensitiveString(`${prefix}${suffix}`.replace(/\/+/g, '/') || '/', 120);
        }

        return routePath || '/';
    }

    const rawUrl = String(req?.originalUrl || req?.url || '/').split('?')[0] || '/';
    const decodedUrl = safeDecodePath(rawUrl);
    if (/^\/api\/v1\/public\/feedback-links(?:\/.*)?$/i.test(decodedUrl)) {
        return '/api/v1/public/feedback-links/[REDACTED]';
    }
    return '[UNMATCHED_ROUTE]';
}

function resolveActorMeta(req) {
    if (req?.auth?.user && typeof req.auth.user === 'object') {
        return {
            auth_type: 'session',
            actor_role: typeof req.auth.user.role === 'string' ? req.auth.user.role : null,
            actor_id: isValidUuid(req.auth.user.id) ? req.auth.user.id.toLowerCase() : null,
        };
    }

    if (req?.serviceAuth && typeof req.serviceAuth === 'object') {
        const rawCredId = req.serviceAuth.credentialId || req.serviceAuth.credential_id;
        return {
            auth_type: 'service_credential',
            actor_role:
                typeof req.serviceAuth.scope === 'string' ? req.serviceAuth.scope : 'SERVICE',
            actor_id: isValidUuid(rawCredId) ? rawCredId.toLowerCase() : null,
        };
    }

    return {
        auth_type: 'anonymous',
        actor_role: null,
        actor_id: null,
    };
}

function createRequestLoggerMiddleware({ logger = defaultLogger } = {}) {
    return function requestLoggerMiddleware(req, res, next) {
        const requestId = sanitizeIncomingRequestId(req?.headers?.['x-request-id']);
        const reqContext = createRequestContext({ requestId });
        req.requestId = requestId;
        if (res.locals && typeof res.locals === 'object') {
            res.locals.requestId = requestId;
        }
        res.setHeader?.('X-Request-Id', requestId);

        const startedAtNs = process.hrtime.bigint();
        let logged = false;

        function emitAccessLog(aborted) {
            if (logged) return;
            logged = true;

            const elapsedMs = Number(process.hrtime.bigint() - startedAtNs) / 1e6;
            const durationMs = Math.round(elapsedMs * 100) / 100;
            const statusCode = Number.isInteger(res.statusCode) ? res.statusCode : 500;
            const actor = resolveActorMeta(req);
            const path = resolveSafeRequestPath(req);
            const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'UNKNOWN';
            const opIds = reqContext.operationIds;

            const payload = {
                request_id: requestId,
                ...(opIds.length > 0 ? { operation_id: opIds[0] } : {}),
                ...(opIds.length > 1 ? { operation_ids: [...opIds] } : {}),
                method,
                path,
                status_code: statusCode,
                duration_ms: durationMs,
                auth_type: actor.auth_type,
                ...(actor.actor_role ? { actor_role: actor.actor_role } : {}),
                ...(actor.actor_id ? { actor_id: actor.actor_id } : {}),
                ...(aborted ? { aborted: true } : {}),
            };

            if (statusCode >= 500) {
                logger.error('http.request', payload);
            } else if (statusCode >= 400) {
                logger.warn('http.request', payload);
            } else {
                logger.info('http.request', payload);
            }
        }

        res.once('finish', () => emitAccessLog(false));
        res.once('close', () => emitAccessLog(!res.writableEnded));

        return runWithRequestContext(reqContext, () => next());
    };
}

module.exports = {
    REQUEST_ID_REGEX,
    sanitizeIncomingRequestId,
    resolveSafeRequestPath,
    resolveActorMeta,
    createRequestLoggerMiddleware,
};
