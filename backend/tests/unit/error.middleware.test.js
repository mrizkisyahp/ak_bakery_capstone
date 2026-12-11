const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const AppError = require('../../src/utils/appError');
const { createErrorHandler } = require('../../src/middlewares/error.middleware');
const { extractSafeErrorCode } = require('../../src/utils/logger.util');

describe('AppError & error.middleware', () => {
    it('menyertakan field opsional code hanya ketika AppError memiliki errorCode', () => {
        const logs = [];
        const handler = createErrorHandler({
            logger: {
                error: (msg, meta) => logs.push({ level: 'error', msg, meta }),
                debug: (msg, meta) => logs.push({ level: 'debug', msg, meta }),
            },
        });

        function invoke(err) {
            let statusCode;
            let body;
            const res = {
                status(code) {
                    statusCode = code;
                    return this;
                },
                json(payload) {
                    body = payload;
                    return this;
                },
            };
            handler(err, { method: 'POST', path: '/api/v1/test' }, res, () => {});
            return { statusCode, body };
        }

        const withoutCode = invoke(new AppError('Gagal validasi', 400));
        assert.equal(withoutCode.statusCode, 400);
        assert.deepEqual(withoutCode.body, {
            status: 'fail',
            message: 'Gagal validasi',
        });
        assert.equal('code' in withoutCode.body, false);

        const withCode = invoke(new AppError('Versi berubah', 409, 'STALE_VERSION'));
        assert.equal(withCode.statusCode, 409);
        assert.deepEqual(withCode.body, {
            status: 'fail',
            message: 'Versi berubah',
            code: 'STALE_VERSION',
        });
        assert.equal(logs.at(-1).meta.status_code, 409);
        assert.equal(extractSafeErrorCode(new AppError('Konflik', 409, 'STALE_VERSION')), 'STALE_VERSION');
        assert.equal(extractSafeErrorCode({ code: '23505' }), '23505');
        assert.equal(extractSafeErrorCode(new AppError('Polos', 400)), null);
    });
});
