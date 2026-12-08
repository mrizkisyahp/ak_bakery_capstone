const AppError = require('../utils/appError');
const { ALLOWED_SERVICE_SCOPES } = require('../validators/serviceCredential.validator');

function extractServiceToken(req) {
    const rawAuth = req.headers?.authorization;
    const rawHeaderToken = req.headers?.['x-service-token'];

    let bearerToken = null;
    if (rawAuth !== undefined) {
        if (typeof rawAuth !== 'string') {
            throw new AppError('Header Authorization tidak valid.', 401);
        }
        const trimmedAuth = rawAuth.trim();
        const match = /^Bearer\s+(\S+)$/i.exec(trimmedAuth);
        if (!match) {
            throw new AppError('Format header Authorization harus Bearer <token>.', 401);
        }
        bearerToken = match[1];
    }

    let xServiceToken = null;
    if (rawHeaderToken !== undefined) {
        if (typeof rawHeaderToken !== 'string') {
            throw new AppError('Header X-Service-Token tidak valid.', 401);
        }
        const trimmedHeader = rawHeaderToken.trim();
        if (!trimmedHeader || /\s/.test(trimmedHeader)) {
            throw new AppError('Format header X-Service-Token tidak valid.', 401);
        }
        xServiceToken = trimmedHeader;
    }

    if (bearerToken && xServiceToken && bearerToken !== xServiceToken) {
        throw new AppError('Header kredensial layanan tidak konsisten.', 401);
    }

    const token = bearerToken || xServiceToken;
    if (!token) {
        throw new AppError('Kredensial layanan diperlukan.', 401);
    }

    return token;
}

function createServiceAuthMiddleware({ serviceCredentialService } = {}) {
    if (
        !serviceCredentialService ||
        typeof serviceCredentialService.authenticateServiceToken !== 'function'
    ) {
        throw new Error('serviceCredentialService wajib disediakan untuk serviceAuthMiddleware.');
    }

    function requireServiceCredential({ scope = 'DS_READ' } = {}) {
        if (!ALLOWED_SERVICE_SCOPES.includes(scope)) {
            throw new Error(`Scope tidak valid pada requireServiceCredential: "${scope}".`);
        }

        return async function authenticateService(req, res, next) {
            try {
                const rawToken = extractServiceToken(req);
                const serviceAuth = await serviceCredentialService.authenticateServiceToken(rawToken, {
                    requiredScope: scope,
                });

                if (!serviceAuth || serviceAuth.scope !== scope) {
                    return next(
                        new AppError('Kredensial layanan tidak memiliki cakupan akses yang diperlukan.', 403)
                    );
                }

                req.serviceAuth = serviceAuth;
                return next();
            } catch (error) {
                return next(error);
            }
        };
    }

    return {
        requireServiceCredential,
    };
}

module.exports = {
    extractServiceToken,
    createServiceAuthMiddleware,
};
