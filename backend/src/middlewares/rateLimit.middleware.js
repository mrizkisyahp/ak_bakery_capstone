const { createHash } = require('node:crypto');
const AppError = require('../utils/appError');
const { parseCookie } = require('../utils/cookie.util');
const { hashToken } = require('../utils/token.util');
const { extractClientIp } = require('../utils/ip.util');
const { createMemoryRateLimitStore } = require('../services/rateLimitStore.service');

const VALID_CHAT_COOKIE_TOKEN_REGEX = /^[0-9a-f]{64}$/;
const SERVICE_TOKEN_REGEX = /^ak_ds_[0-9a-f]{64}$/;

function createDualRateLimiter({
    windowMs,
    maxPerKey,
    maxPerIp,
    getAccountKey,
    accountBucketLabel,
    errorMessage,
    namespace = 'default',
    store,
    maxEntries = 10000,
    now = () => Date.now(),
    onBlocked = (info) => {
        console.warn(`[AUTH_RATE_LIMIT] Blocked (${info.bucket}) retryAfter=${info.retryAfterSec}s`);
    },
}) {
    const activeStore = store || createMemoryRateLimitStore({ maxEntries, now });

    function buildKeys(req) {
        const ip = extractClientIp(req);
        return { ip, accountKey: getAccountKey(req, ip) };
    }

    function applyResult(result, res, next) {
        if (!result.allowed) {
            const retryAfterSec = Math.max(
                1,
                Math.ceil((result.retryAfterMs || windowMs) / 1000)
            );
            res.set('Retry-After', String(retryAfterSec));
            const bucket = result.blockedBucket === 'ip' ? 'ip' : accountBucketLabel;
            onBlocked({ bucket, retryAfterSec });
            return next(new AppError(errorMessage, 429));
        }
        return next();
    }

    function middleware(req, res, next) {
        try {
            const { ip, accountKey } = buildKeys(req);
            const result = activeStore.consume({
                namespace,
                ipKey: ip,
                accountKey,
                maxPerIp,
                maxPerKey,
                windowMs,
            });

            if (result && typeof result.then === 'function') {
                return result.then(
                    (resolved) => applyResult(resolved, res, next),
                    (err) => next(err)
                );
            }

            return applyResult(result, res, next);
        } catch (err) {
            return next(err);
        }
    }

    middleware.clearAccountBucket = (req) => {
        const { accountKey } = buildKeys(req);
        return activeStore.clearAccount(namespace, accountKey);
    };

    middleware.reset = () => activeStore.reset(namespace);

    return middleware;
}

function createLoginRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'login',
        ...options,
        getAccountKey: (req, ip) => {
            const rawIdentifier = typeof req.body?.identifier === 'string' ? req.body.identifier : '';
            const normalizedIdentifier = rawIdentifier.trim().toLowerCase();
            return `${ip}|${normalizedIdentifier}`;
        },
        accountBucketLabel: 'ip_identifier',
        errorMessage: 'Terlalu banyak percobaan login. Coba lagi nanti.',
    });
}

function createChangePasswordRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'change_password',
        ...options,
        getAccountKey: (req) => `user:${req.auth?.user?.id || 'unknown'}`,
        accountBucketLabel: 'user',
        errorMessage: 'Terlalu banyak percobaan ganti password. Coba lagi nanti.',
    });
}

function getChatRateLimitKey(req, ip, cookieName) {
    const rawToken = parseCookie(req.headers?.cookie, cookieName);
    if (typeof rawToken === 'string' && VALID_CHAT_COOKIE_TOKEN_REGEX.test(rawToken)) {
        return `chat:${hashToken(rawToken)}`;
    }
    return `anon:${ip}`;
}

function createPublicChatRateLimiter({ cookieName = 'ak_chat_session', ...options }) {
    return createDualRateLimiter({
        namespace: 'public_chat',
        onBlocked: (info) => {
            console.warn(`[CHAT_RATE_LIMIT] Blocked (${info.bucket}) retryAfter=${info.retryAfterSec}s`);
        },
        ...options,
        getAccountKey: (req, ip) => getChatRateLimitKey(req, ip, cookieName),
        accountBucketLabel: 'chat_session',
        errorMessage: 'Terlalu banyak pesan chatbot. Coba lagi beberapa saat lagi.',
    });
}

function createPublicChatReadRateLimiter({ cookieName = 'ak_chat_session', ...options }) {
    return createDualRateLimiter({
        namespace: 'public_chat_read',
        onBlocked: (info) => {
            console.warn(`[CHAT_RATE_LIMIT] Blocked (${info.bucket}) retryAfter=${info.retryAfterSec}s`);
        },
        ...options,
        getAccountKey: (req, ip) => getChatRateLimitKey(req, ip, cookieName),
        accountBucketLabel: 'chat_read_session',
        errorMessage: 'Terlalu banyak permintaan riwayat chat. Coba lagi nanti.',
    });
}

function createForgotPasswordRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'forgot_password',
        ...options,
        getAccountKey: (req) => {
            const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
            return `forgot:${rawEmail.trim().toLowerCase()}`;
        },
        accountBucketLabel: 'forgot_email',
        errorMessage: 'Terlalu banyak permintaan reset password. Coba lagi nanti.',
    });
}

function createResetPasswordRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'reset_password',
        ...options,
        getAccountKey: (req, ip) => {
            const raw = typeof req.body?.token === 'string' ? req.body.token : '';
            if (!raw) {
                return `reset:empty:${ip}`;
            }
            return `reset:${createHash('sha256').update(raw, 'utf8').digest('hex')}`;
        },
        accountBucketLabel: 'reset_token',
        errorMessage: 'Terlalu banyak percobaan reset password. Coba lagi nanti.',
    });
}

function createPublicFeedbackRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'public_feedback',
        onBlocked: (info) => {
            console.warn(
                `[FEEDBACK_RATE_LIMIT] Blocked (${info.bucket}) retryAfter=${info.retryAfterSec}s`
            );
        },
        ...options,
        getAccountKey: (req, ip) => {
            const rawCode =
                typeof req.body?.public_code === 'string' ? req.body.public_code.trim() : '';
            if (!rawCode) {
                return `feedback_general:${ip}`;
            }
            return `feedback_code:${ip}|${createHash('sha256').update(rawCode, 'utf8').digest('hex')}`;
        },
        accountBucketLabel: 'feedback_submit',
        errorMessage: 'Terlalu banyak pengiriman feedback. Coba lagi beberapa saat lagi.',
    });
}

function createPublicFeedbackReadRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'public_feedback_read',
        onBlocked: (info) => {
            console.warn(
                `[FEEDBACK_RATE_LIMIT] Blocked (${info.bucket}) retryAfter=${info.retryAfterSec}s`
            );
        },
        ...options,
        getAccountKey: (req, ip) => `feedback_read:${ip}`,
        accountBucketLabel: 'feedback_read',
        errorMessage: 'Terlalu banyak permintaan daftar feedback. Coba lagi nanti.',
    });
}

function createPublicFeedbackLinkReadRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'public_feedback_link_read',
        onBlocked: (info) => {
            console.warn(
                `[FEEDBACK_RATE_LIMIT] Blocked (${info.bucket}) retryAfter=${info.retryAfterSec}s`
            );
        },
        ...options,
        getAccountKey: (req, ip) => {
            const rawCode =
                typeof req.params?.code === 'string' ? req.params.code.trim() : '';
            if (!rawCode) {
                return `feedback_link:${ip}`;
            }
            return `feedback_link:${ip}|${createHash('sha256').update(rawCode, 'utf8').digest('hex')}`;
        },
        accountBucketLabel: 'feedback_link',
        errorMessage: 'Terlalu banyak permintaan tautan feedback. Coba lagi nanti.',
    });
}

function extractRawServiceTokenForRateLimit(req) {
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string') {
        const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
        if (match) {
            return match[1];
        }
    }
    const headerToken = req.headers?.['x-service-token'];
    if (typeof headerToken === 'string') {
        const trimmed = headerToken.trim();
        if (trimmed && !/\s/.test(trimmed)) {
            return trimmed;
        }
    }
    return '';
}

function createDsReadRateLimiter(options) {
    return createDualRateLimiter({
        namespace: 'ds_read',
        onBlocked: (info) => {
            console.warn(
                `[DS_RATE_LIMIT] Blocked (${info.bucket}) retryAfter=${info.retryAfterSec}s`
            );
        },
        ...options,
        getAccountKey: (req, ip) => {
            const rawToken = extractRawServiceTokenForRateLimit(req);
            if (SERVICE_TOKEN_REGEX.test(rawToken)) {
                return `ds_cred:${createHash('sha256').update(rawToken, 'utf8').digest('hex')}`;
            }
            return `ds_anon:${ip}`;
        },
        accountBucketLabel: 'ds_credential',
        errorMessage: 'Terlalu banyak permintaan dataset Data Science. Coba lagi nanti.',
    });
}

module.exports = {
    createDualRateLimiter,
    createLoginRateLimiter,
    createChangePasswordRateLimiter,
    createForgotPasswordRateLimiter,
    createResetPasswordRateLimiter,
    createPublicChatRateLimiter,
    createPublicChatReadRateLimiter,
    createPublicFeedbackRateLimiter,
    createPublicFeedbackReadRateLimiter,
    createPublicFeedbackLinkReadRateLimiter,
    createDsReadRateLimiter,
};

