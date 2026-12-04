const AppError = require('../utils/appError');

const IDEMPOTENCY_KEY_REGEX = /^[\x21-\x7E]{1,128}$/;

function parseIdempotencyKey(rawValue) {
    if (typeof rawValue !== 'string') {
        throw new AppError('Header Idempotency-Key wajib berupa teks yang valid.', 400);
    }

    const trimmed = rawValue.trim();
    if (!IDEMPOTENCY_KEY_REGEX.test(trimmed)) {
        throw new AppError(
            'Header Idempotency-Key harus berisi 1-128 karakter ASCII yang dapat dicetak tanpa spasi.',
            400
        );
    }

    return trimmed;
}

function requireIdempotencyKey({ required = true } = {}) {
    return (req, res, next) => {
        const rawHeader = req.get('Idempotency-Key');

        if (rawHeader === undefined || rawHeader.trim() === '') {
            if (!required) {
                req.idempotencyKey = null;
                return next();
            }
            return next(new AppError('Header Idempotency-Key wajib diisi.', 400));
        }

        try {
            req.idempotencyKey = parseIdempotencyKey(rawHeader);
            return next();
        } catch (error) {
            return next(error);
        }
    };
}

module.exports = {
    IDEMPOTENCY_KEY_REGEX,
    parseIdempotencyKey,
    requireIdempotencyKey,
};
