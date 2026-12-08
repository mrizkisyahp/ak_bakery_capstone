const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadRuntimeConfig, validateProductionRuntimeConfig } = require('../../src/config/runtime.config');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadMailConfig } = require('../../src/config/mail.config');
const { parseDatabaseConfig } = require('../../src/config/db');
const {
    parseTestDatabaseUrl,
    loadTestDatabaseConfig,
    verifyTestDatabaseConnection,
} = require('../../src/config/testDb.config');
const { createGracefulShutdown } = require('../../src/utils/gracefulShutdown.util');
const AppError = require('../../src/utils/appError');
const errorHandler = require('../../src/middlewares/error.middleware');

const VALID_PROD_ENV = {
    APP_ENV: 'production',
    NODE_ENV: 'production',
    APP_DEBUG: 'false',
    PORT: '10000',
    HOST: '0.0.0.0',
    SHUTDOWN_TIMEOUT_MS: '10000',
    DATABASE_URL: 'postgresql://ak_user:secret@ep-demo.neon.tech:5432/ak_bakery?sslmode=require',
    DB_SSL: 'true',
    CORS_ORIGIN: 'https://akbakery.vercel.app',
    TRUST_PROXY: '1',
    SESSION_COOKIE_NAME: '__Host-ak_session',
    SESSION_TTL_DAYS: '7',
    COOKIE_SECURE: 'true',
    COOKIE_SAME_SITE: 'lax',
    AUTH_RATE_LIMIT_WINDOW_MS: '900000',
    AUTH_RATE_LIMIT_MAX: '10',
    AUTH_RATE_LIMIT_IP_MAX: '50',
    MAIL_PROVIDER: 'brevo',
    BREVO_API_BASE_URL: 'https://api.brevo.com/v3',
    BREVO_API_KEY: 'xkeysib-test-secret',
    MAIL_FROM_ADDRESS: 'no-reply@adiskiranibakery.com',
    FRONTEND_BASE_URL: 'https://akbakery.vercel.app',
    MEDIA_PROVIDER: 'cloudinary',
    CLOUDINARY_CLOUD_NAME: 'ak-cloud',
    CLOUDINARY_API_KEY: 'cloud-key',
    CLOUDINARY_API_SECRET: 'cloud-secret',
    RATE_LIMIT_STORE: 'upstash_rest',
    UPSTASH_REDIS_REST_URL: 'https://demo.upstash.io',
    UPSTASH_REDIS_REST_TOKEN: 'upstash-token',
    SYNC_JOB_CRON_SECRET: '0123456789abcdef0123456789abcdef',
    AI_SERVICE_BASE_URL: 'https://ai.akbakery.internal',
    AI_SERVICE_API_KEY: 'ai-secret',
    DS_SERVICE_BASE_URL: 'https://ds.akbakery.internal',
    DS_SERVICE_API_KEY: 'ds-secret',
};

describe('runtime.config & fail-fast production validation', () => {
    it('lolos ketika seluruh konfigurasi production valid', () => {
        const cfg = validateProductionRuntimeConfig(VALID_PROD_ENV);
        assert.equal(cfg.runtimeConfig.isProd, true);
        assert.equal(cfg.runtimeConfig.port, 10000);
        assert.equal(cfg.dbConfig.source, 'DATABASE_URL');
        assert.deepEqual(cfg.dbConfig.ssl, { rejectUnauthorized: true });
        assert.equal(cfg.redisConfig.store, 'upstash_rest');
    });

    it('menolak konfigurasi production yang tidak aman secara fail-fast', () => {
        const badCases = [
            [{ ...VALID_PROD_ENV, APP_ENV: 'dev', NODE_ENV: 'production' }, /bertentangan/],
            [{ ...VALID_PROD_ENV, APP_DEBUG: 'true' }, /APP_DEBUG/],
            [{ ...VALID_PROD_ENV, DATABASE_URL: 'postgresql://ak_user:secret@host/db?sslmode=disable', DB_SSL: 'false' }, /SSL/],
            [{ ...VALID_PROD_ENV, TRUST_PROXY: '0' }, /TRUST_PROXY/],
            [{ ...VALID_PROD_ENV, CORS_ORIGIN: 'http://akbakery.vercel.app' }, /https/],
            [{ ...VALID_PROD_ENV, RATE_LIMIT_STORE: 'memory' }, /memory/i],
            [{ ...VALID_PROD_ENV, MEDIA_PROVIDER: 'memory' }, /MEDIA_PROVIDER/],
            [{ ...VALID_PROD_ENV, CLOUDINARY_API_SECRET: '' }, /CLOUDINARY_API_SECRET/],
            [{ ...VALID_PROD_ENV, SYNC_JOB_CRON_SECRET: 'too-short' }, /SYNC_JOB_CRON_SECRET/],
            [{ ...VALID_PROD_ENV, AI_SERVICE_BASE_URL: 'http://ai.local', AI_SERVICE_API_KEY: 'k' }, /AI_SERVICE_BASE_URL/],
            [{ ...VALID_PROD_ENV, AI_SERVICE_API_KEY: '' }, /AI_SERVICE_API_KEY/],
            [{ ...VALID_PROD_ENV, DS_SERVICE_BASE_URL: 'http://ds.local', DS_SERVICE_API_KEY: 'k' }, /DS_SERVICE_BASE_URL/],
            [{ ...VALID_PROD_ENV, TRUST_PROXY: '2', PROXY_SHARED_SECRET: '' }, /PROXY_SHARED_SECRET/],
            [{ ...VALID_PROD_ENV, TRUST_PROXY: '2', PROXY_SHARED_SECRET: 'too-short' }, /PROXY_SHARED_SECRET/],
            [{ ...VALID_PROD_ENV, PROXY_SHARED_SECRET: 'bad secret\nvalue-with-whitespace-32' }, /PROXY_SHARED_SECRET/],
        ];

        for (const [env, pattern] of badCases) {
            assert.throws(() => validateProductionRuntimeConfig(env), pattern);
        }

        const proxyTwoCfg = validateProductionRuntimeConfig({
            ...VALID_PROD_ENV,
            TRUST_PROXY: '2',
            PROXY_SHARED_SECRET: '0123456789abcdef0123456789abcdef',
        });
        assert.equal(proxyTwoCfg.authConfig.trustProxy, 2);
        assert.equal(proxyTwoCfg.authConfig.proxySharedSecret.length, 32);

        assert.throws(() => loadRuntimeConfig({ PORT: '70000' }), /PORT/);
    });
});

describe('db.js & testDb.config.js isolasi target database', () => {
    it('parseDatabaseConfig membaca Neon DATABASE_URL dengan SSL dan memblokir test mode tanpa TEST_DATABASE_URL', () => {
        const parsed = parseDatabaseConfig({
            DATABASE_URL: 'postgresql://user:pw@ep.neon.tech:5432/ak_prod?sslmode=require',
            DB_POOL_MAX: '8',
        });
        assert.equal(parsed.host, 'ep.neon.tech');
        assert.equal(parsed.database, 'ak_prod');
        assert.equal(parsed.max, 8);
        assert.deepEqual(parsed.ssl, { rejectUnauthorized: true });

        assert.throws(
            () => parseDatabaseConfig({ AK_TEST_DB_MODE: '1', DB_CONNECTION: 'pgsql', DB_HOST: '127.0.0.1', DB_DATABASE: 'x', DB_USERNAME: 'u' }),
            /TEST_DATABASE_URL/
        );
    });

    it('loadTestDatabaseConfig & verifyTestDatabaseConnection menolak DB sistem, sama dengan .env app, dan role superuser', async () => {
        assert.throws(
            () => parseTestDatabaseUrl('postgresql://u@127.0.0.1:5432/postgres'),
            /Database sistem/
        );
        assert.throws(
            () =>
                loadTestDatabaseConfig(
                    { TEST_DATABASE_URL: 'postgresql://u@localhost:5432/ak_app' },
                    { appDbIdentity: { host: '127.0.0.1', port: 5432, database: 'ak_app' } }
                ),
            /database aplikasi/
        );
        assert.throws(
            () =>
                loadTestDatabaseConfig(
                    { APP_ENV: 'production', TEST_DATABASE_URL: 'postgresql://u@127.0.0.1:5432/ak_test' },
                    { appDbIdentity: null }
                ),
            /production/
        );

        const cfg = loadTestDatabaseConfig(
            { TEST_DATABASE_URL: 'postgresql://ak_bakery_test_user@127.0.0.1:5432/ak_bakery_test' },
            { appDbIdentity: { host: '127.0.0.1', port: 5432, database: 'ak_bakery_app' } }
        );

        await assert.rejects(
            () =>
                verifyTestDatabaseConnection(
                    {
                        query: async () => ({
                            rows: [{ database: 'ak_bakery_test', username: 'ak_bakery_test_user', server_port: 5432, is_superuser: true }],
                        }),
                    },
                    cfg
                ),
            /superuser/
        );

        const verified = await verifyTestDatabaseConnection(
            {
                query: async () => ({
                    rows: [{ database: 'ak_bakery_test', username: 'ak_bakery_test_user', server_port: 5432, is_superuser: false }],
                }),
            },
            cfg
        );
        assert.equal(verified.isSuperuser, false);
        assert.equal(verified.database, 'ak_bakery_test');
    });
});

describe('gracefulShutdown & errorHandler', () => {
    it('menutup server → flush mail → store → database secara berurutan dan idempoten', async () => {
        const events = [];
        const exitCodes = [];
        const fakeServer = {
            listening: true,
            close: (cb) => {
                events.push('server.close');
                cb();
            },
            closeIdleConnections: () => events.push('server.closeIdle'),
        };

        const shutdown = createGracefulShutdown({
            server: fakeServer,
            flushPendingTasks: async () => events.push('flushMail'),
            closeRateLimitStore: async () => events.push('closeStore'),
            closeDatabase: async () => events.push('closeDb'),
            exit: (code) => exitCodes.push(code),
            logger: { error: () => {} },
        });

        await Promise.all([
            shutdown({ signal: 'SIGTERM', exitCode: 0 }),
            shutdown({ signal: 'SIGINT', exitCode: 0 }),
        ]);

        assert.deepEqual(events, [
            'server.close',
            'server.closeIdle',
            'flushMail',
            'closeStore',
            'closeDb',
        ]);
        assert.deepEqual(exitCodes, [0]);
    });

    it('tetap menutup resource lain dan exit(1) ketika salah satu langkah gagal', async () => {
        const events = [];
        const exitCodes = [];
        const shutdown = createGracefulShutdown({
            server: { listening: false },
            flushPendingTasks: async () => {
                events.push('flushFail');
                throw new Error('mail flush fail');
            },
            closeRateLimitStore: async () => events.push('closeStore'),
            closeDatabase: async () => events.push('closeDb'),
            exit: (code) => exitCodes.push(code),
            logger: { error: () => {} },
        });

        await shutdown({ signal: 'SIGTERM', exitCode: 0 });
        assert.deepEqual(events, ['flushFail', 'closeStore', 'closeDb']);
        assert.deepEqual(exitCodes, [1]);
    });

    it('errorHandler menyembunyikan detail 500 & non-operational, namun mempertahankan pesan aman 502/503/504 operasional di production', () => {
        const prevAppEnv = process.env.APP_ENV;
        const prevNodeEnv = process.env.NODE_ENV;
        const prevDebug = process.env.APP_DEBUG;
        process.env.APP_ENV = 'dev';
        process.env.NODE_ENV = 'production';
        process.env.APP_DEBUG = 'true';

        const invokeError = (err) => {
            let status = null;
            let body = null;
            errorHandler(
                err,
                {},
                {
                    status: (code) => {
                        status = code;
                        return {
                            json: (payload) => {
                                body = payload;
                            },
                        };
                    },
                },
                () => {}
            );
            return { status, body };
        };

        try {
            const unexp500 = invokeError(new Error('internal secret db string'));
            assert.equal(unexp500.status, 500);
            assert.equal(unexp500.body.message, 'Terjadi kesalahan internal pada server');
            assert.equal(unexp500.body.stack, undefined);

            const op500 = invokeError(new AppError('secret internal 500', 500));
            assert.equal(op500.status, 500);
            assert.equal(op500.body.message, 'Terjadi kesalahan internal pada server');
            assert.equal(op500.body.stack, undefined);

            const op503 = invokeError(new AppError('Layanan sementara tidak tersedia.', 503));
            assert.equal(op503.status, 503);
            assert.equal(op503.body.message, 'Layanan sementara tidak tersedia.');
            assert.equal(op503.body.stack, undefined);
        } finally {
            process.env.APP_ENV = prevAppEnv;
            process.env.NODE_ENV = prevNodeEnv;
            process.env.APP_DEBUG = prevDebug;
        }
    });
});

describe('Audit remediation checks (M-2, M-3, M-4, L-7)', () => {
    it('[M-2] & [L-7] kapitalisasi/spasi APP_ENV/NODE_ENV tidak mem-bypass guard production dan konflik non-prod+prod ditolak', () => {
        assert.throws(
            () =>
                loadAuthConfig({
                    APP_ENV: ' PRODUCTION ',
                    CORS_ORIGIN: 'https://ak.vercel.app',
                    TRUST_PROXY: '1',
                    SESSION_COOKIE_NAME: 'ak_session',
                    SESSION_TTL_DAYS: '7',
                    COOKIE_SECURE: 'false',
                    COOKIE_SAME_SITE: 'lax',
                    AUTH_RATE_LIMIT_WINDOW_MS: '900000',
                    AUTH_RATE_LIMIT_MAX: '10',
                    AUTH_RATE_LIMIT_IP_MAX: '50',
                }),
            /COOKIE_SECURE wajib "true"/
        );

        assert.throws(
            () => loadMailConfig({ NODE_ENV: ' PRODUCTION ', MAIL_PROVIDER: 'outbox' }),
            /MAIL_PROVIDER wajib "brevo"/
        );

        assert.throws(
            () =>
                validateProductionRuntimeConfig({
                    ...VALID_PROD_ENV,
                    APP_ENV: 'PRODUCTION',
                    NODE_ENV: 'PRODUCTION',
                    COOKIE_SECURE: 'false',
                }),
            /COOKIE_SECURE/
        );

        assert.throws(
            () => validateProductionRuntimeConfig({ ...VALID_PROD_ENV, APP_ENV: 'test', NODE_ENV: 'production' }),
            /bertentangan/
        );

        assert.throws(
            () =>
                loadTestDatabaseConfig({
                    APP_ENV: ' PRODUCTION ',
                    TEST_DATABASE_URL: 'postgresql://ak_bakery_test_user@127.0.0.1:5432/ak_bakery_test',
                }),
            /production/
        );
    });

    it('[M-3] testDb.config menolak host [::1] yang sama dan menolak tabrakan env DATABASE_URL / DB_* pada CI', () => {
        assert.throws(
            () =>
                loadTestDatabaseConfig(
                    { TEST_DATABASE_URL: 'postgresql://ak_test@[::1]:5432/ak_app' },
                    { appDbIdentity: { host: 'localhost', port: 5432, database: 'ak_app' } }
                ),
            /database aplikasi/
        );

        assert.throws(
            () =>
                loadTestDatabaseConfig({
                    TEST_DATABASE_URL: 'postgresql://ak_test@ep.neon.tech:5432/ak_ci_app',
                    DATABASE_URL: 'postgresql://owner:pw@ep.neon.tech:5432/ak_ci_app?sslmode=require',
                }),
            /database aplikasi/
        );

        assert.throws(
            () =>
                loadTestDatabaseConfig({
                    TEST_DATABASE_URL: 'postgresql://ak_test@127.0.0.1:5432/ak_ci_db',
                    DB_HOST: 'localhost',
                    DB_PORT: '5432',
                    DB_DATABASE: 'ak_ci_db',
                }),
            /database aplikasi/
        );
    });

    it('[M-4] validasi ketat DB_SSL_REJECT_UNAUTHORIZED dan MEDIA_PROVIDER di production', () => {
        assert.throws(
            () =>
                validateProductionRuntimeConfig({
                    ...VALID_PROD_ENV,
                    DB_SSL_REJECT_UNAUTHORIZED: 'false',
                }),
            /DB_SSL_REJECT_UNAUTHORIZED/
        );

        assert.throws(
            () =>
                validateProductionRuntimeConfig({
                    ...VALID_PROD_ENV,
                    DB_SSL_REJECT_UNAUTHORIZED: 'no',
                }),
            /DB_SSL_REJECT_UNAUTHORIZED/
        );

        assert.throws(
            () =>
                validateProductionRuntimeConfig({
                    ...VALID_PROD_ENV,
                    MEDIA_PROVIDER: 's3',
                }),
            /MEDIA_PROVIDER/
        );
    });

    it('[L-7] createGracefulShutdown mengeskalasi exit code ke 1 jika sinyal fatal tiba saat drain SIGTERM', async () => {
        let releaseClose;
        const closeGate = new Promise((resolve) => {
            releaseClose = resolve;
        });
        const exitCodes = [];

        const shutdown = createGracefulShutdown({
            server: {
                listening: true,
                close: (cb) => closeGate.then(() => cb()),
                closeIdleConnections: () => {},
            },
            flushPendingTasks: async () => {},
            closeRateLimitStore: async () => {},
            closeDatabase: async () => {},
            exit: (code) => exitCodes.push(code),
            logger: { error: () => {} },
        });

        const firstPromise = shutdown({ signal: 'SIGTERM', exitCode: 0 });
        const secondPromise = shutdown({ signal: 'uncaughtException', exitCode: 1 });
        releaseClose();
        await Promise.all([firstPromise, secondPromise]);
        assert.deepEqual(exitCodes, [1]);
    });

    it('memetakan SQLSTATE 40P01 deadlock menjadi 503 retryable yang aman', () => {
        const handler = errorHandler.createErrorHandler({
            logger: { error: () => {}, debug: () => {} },
        });
        const err = new Error('deadlock detected on relation stock');
        err.code = '40P01';
        let capturedStatus = null;
        let capturedBody = null;
        const res = {
            status(code) {
                capturedStatus = code;
                return this;
            },
            json(payload) {
                capturedBody = payload;
                return this;
            },
        };
        handler(err, { requestId: 'req-deadlock-1', method: 'POST' }, res, () => {});
        assert.equal(capturedStatus, 503);
        assert.equal(capturedBody.status, 'error');
        assert.equal(capturedBody.message.includes('relation stock'), false);
    });
});
