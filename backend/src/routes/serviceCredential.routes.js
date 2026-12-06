const express = require('express');
const AppError = require('../utils/appError');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam } = validate;
const {
    emptyQuerySchema,
    createCreateServiceCredentialSchema,
    revokeServiceCredentialSchema,
    listServiceCredentialsQuerySchema,
} = require('../validators/serviceCredential.validator');
const { successResponse } = require('../utils/response');

function requireJsonContentType(req, res, next) {
    if (!req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function requireOptionalJsonContentType(req, res, next) {
    const hasBody =
        (req.headers['content-length'] && req.headers['content-length'] !== '0') ||
        Boolean(req.headers['transfer-encoding']);
    const contentType = req.get('content-type');
    if ((hasBody || contentType !== undefined) && !req.is('application/json')) {
        return next(new AppError('Content-Type harus application/json.', 415));
    }
    return next();
}

function prepareOptionalBody(req, res, next) {
    if (req.body === undefined) {
        req.body = {};
    }
    return next();
}

function createServiceCredentialsRouter({
    serviceCredentialService,
    dsConfig,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;
    const createSchema = createCreateServiceCredentialSchema(dsConfig?.credentialMaxTtlDays);

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(listServiceCredentialsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    status,
                    scope,
                    search,
                    sort_by: sortBy,
                    sort_order: sortOrder,
                } = req.validatedQuery;

                const data = await serviceCredentialService.listCredentials({
                    page,
                    limit,
                    status,
                    scope,
                    search,
                    sortBy,
                    sortOrder: sortOrder.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar kredensial layanan.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kredensial layanan'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const credential = await serviceCredentialService.getCredentialById(req.params.id);
                return successResponse(res, 200, 'Detail kredensial layanan.', {
                    service_credential: credential,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        requireJsonContentType,
        express.json({ limit: '10kb' }),
        validate(createSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const result = await serviceCredentialService.createCredential({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(
                    res,
                    201,
                    'Kredensial layanan berhasil dibuat. Simpan token sekarang karena tidak akan ditampilkan lagi.',
                    result
                );
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/:id/revoke',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kredensial layanan'),
        requireOptionalJsonContentType,
        express.json({ limit: '10kb' }),
        prepareOptionalBody,
        validate(revokeServiceCredentialSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const credential = await serviceCredentialService.revokeCredential({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    credentialId: req.params.id,
                    reason: req.body?.reason ?? null,
                });

                return successResponse(res, 200, 'Kredensial layanan berhasil dicabut.', {
                    service_credential: credential,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createServiceCredentialsRouter };
