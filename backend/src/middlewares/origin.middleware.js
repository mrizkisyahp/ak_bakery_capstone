const AppError = require('../utils/appError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function createOriginCheck(allowedOrigins) {
    const allowedSet = new Set(allowedOrigins);

    return function requireAllowedOrigin(req, res, next) {
        if (SAFE_METHODS.has((req.method || '').toUpperCase())) {
            return next();
        }

        const rawOrigin = req.get('origin');

        if (rawOrigin !== undefined) {
            if (rawOrigin === '' || rawOrigin === 'null' || !allowedSet.has(rawOrigin)) {
                return next(new AppError('Origin tidak diizinkan.', 403));
            }
            return next();
        }

        const rawReferer = req.get('referer');
        if (!rawReferer) {
            return next(new AppError('Origin request wajib disertakan.', 403));
        }

        let refererOrigin;
        try {
            refererOrigin = new URL(rawReferer).origin;
        } catch {
            return next(new AppError('Referer tidak valid.', 403));
        }

        if (refererOrigin === 'null' || !allowedSet.has(refererOrigin)) {
            return next(new AppError('Origin tidak diizinkan.', 403));
        }

        return next();
    };
}

module.exports = { createOriginCheck };
