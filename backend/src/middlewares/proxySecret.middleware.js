const crypto = require('node:crypto');
const AppError = require('../utils/appError');

function sha256Digest(value) {
    return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

function normalizeProxyGuardPath(rawUrl) {
    const base = String(rawUrl || '/').split('?')[0] || '/';
    const collapsed = base.replace(/\/+/g, '/');
    if (collapsed.length > 1 && collapsed.endsWith('/')) {
        return collapsed.slice(0, -1);
    }
    return collapsed || '/';
}

function isProxyGuardExemptPath(rawUrl) {
    const normalized = normalizeProxyGuardPath(rawUrl);
    if (normalized.includes('..') || /%2e/i.test(normalized)) {
        return false;
    }
    const lower = normalized.toLowerCase();
    if (
        lower === '/api/v1/health' ||
        lower === '/api/v1/health/live' ||
        lower === '/api/v1/health/ready'
    ) {
        return true;
    }
    if (lower === '/api/v1/internal' || lower.startsWith('/api/v1/internal/')) {
        return true;
    }
    if (lower === '/api/v1/ds' || lower.startsWith('/api/v1/ds/')) {
        return true;
    }
    return false;
}

function createProxySecretGuard(proxySharedSecret) {
    const normalizedSecret =
        typeof proxySharedSecret === 'string' ? proxySharedSecret.trim() : '';

    if (!normalizedSecret) {
        return function passThroughProxyGuard(req, res, next) {
            return next();
        };
    }

    const expectedDigest = sha256Digest(normalizedSecret);

    return function verifyProxySecretGuard(req, res, next) {
        const provided = req.get('x-proxy-secret');
        const hasValidSecret =
            typeof provided === 'string' &&
            provided.length > 0 &&
            crypto.timingSafeEqual(expectedDigest, sha256Digest(provided));

        if (hasValidSecret) {
            req.proxyGuardExempt = false;
            return next();
        }

        if (isProxyGuardExemptPath(req.path || req.originalUrl)) {
            req.proxyGuardExempt = true;
            return next();
        }

        return next(
            new AppError('Akses langsung tanpa header proxy yang sah tidak diizinkan.', 403)
        );
    };
}

module.exports = {
    createProxySecretGuard,
    normalizeProxyGuardPath,
    isProxyGuardExemptPath,
};
