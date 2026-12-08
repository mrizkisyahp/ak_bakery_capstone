const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const express = require('express');
const dotenv = require('dotenv');

const {
    runWithRequestContext,
    getRequestId,
    recordRequestOperationId,
    getRequestOperationIds,
} = require('../../src/utils/requestContext.util');
const {
    parseLogLevel,
    resolveDefaultLogLevel,
    extractSafeErrorCode,
    scrubSensitiveString,
    sanitizeLogMeta,
    createLogger,
} = require('../../src/utils/logger.util');
const {
    sanitizeIncomingRequestId,
    resolveSafeRequestPath,
    resolveActorMeta,
    createRequestLoggerMiddleware,
} = require('../../src/middlewares/requestLogger.middleware');
const { createErrorHandler } = require('../../src/middlewares/error.middleware');
const createApiRouter = require('../../src/routes');
const {
    createMemoryRateLimitStore,
    createUpstashRedisRateLimitStore,
    createRedisRateLimitStore,
} = require('../../src/services/rateLimitStore.service');
const { loadRuntimeConfig, validateProductionRuntimeConfig } = require('../../src/config/runtime.config');
const { sanitizePrefix, parseRetentionDays, buildPgEnv, pruneExpiredBackups, runBackup } = require('../../scripts/db-backup');
const { scanTrackedFiles } = require('../../scripts/check-secret-hygiene');
const { validateTargetDatabaseName, compareInventories } = require('../../scripts/db-restore-drill');
const AppError = require('../../src/utils/appError');

function createCaptureLogger(level = 'debug') {
    const records = [];
    const stdoutLines = [];
    const stderrLines = [];
    const logger = createLogger({
        level,
        writeStdout: (line) => {
            stdoutLines.push(line);
            records.push(JSON.parse(line));
        },
        writeStderr: (line) => {
            stderrLines.push(line);
            records.push(JSON.parse(line));
        },
    });
    return { logger, records, stdoutLines, stderrLines };
}

describe('Slice 23 Unit: Request Context, Logger & PII/Secret Redaction', () => {
    it('AsyncLocalStorage menyimpan request_id dan deduplikasi operation_id secara terisolasi', async () => {
        assert.equal(getRequestId(), null);
        assert.deepEqual(getRequestOperationIds(), []);

        await runWithRequestContext({ requestId: 'req-abc-1234' }, async () => {
            assert.equal(getRequestId(), 'req-abc-1234');
            recordRequestOperationId('11111111-1111-4111-8111-111111111111');
            recordRequestOperationId('11111111-1111-4111-8111-111111111111');
            await new Promise((r) => setTimeout(r, 5));
            recordRequestOperationId('22222222-2222-4222-8222-222222222222');

            assert.deepEqual(getRequestOperationIds(), [
                '11111111-1111-4111-8111-111111111111',
                '22222222-2222-4222-8222-222222222222',
            ]);
        });

        assert.equal(getRequestId(), null);
    });

    it('logger JSON memfilter level, meredaksi key sensitif/PII, URL secret, token, & injeksi CRLF', () => {
        assert.equal(parseLogLevel(' WARN '), 'warn');
        assert.throws(() => parseLogLevel('verbose'), /LOG_LEVEL/);
        assert.equal(resolveDefaultLogLevel({ AK_TEST_DB_MODE: '1' }), 'silent');
        assert.equal(resolveDefaultLogLevel({ AK_TEST_DB_MODE: '1', LOG_LEVEL: 'error' }), 'error');

        const circular = { label: 'loop' };
        circular.self = circular;

        const { logger, records, stdoutLines, stderrLines } = createCaptureLogger('info');
        logger.debug('debug.ignored', { msg: 'skip' });
        assert.equal(records.length, 0);

        runWithRequestContext({ requestId: 'req-log-0001' }, () => {
            recordRequestOperationId('33333333-3333-4333-8333-333333333333');
            logger.info('audit.test', {
                password: 'SuperSecretPassword!',
                authorization: 'Bearer tok_abc123',
                cookie: '__Host-ak_session=rawtoken',
                public_code: 'secretQrCode123456789012',
                email: 'kasir@adiskiranibakery.com',
                phone_number: '08123456789',
                msg: 'Fail connect postgres://user:secretpass@db.example.com:5432/ak\r\nFAKE LINE with owner@example.com & xkeysib-abcdef123456',
                circular,
            });

            const err = new Error('raw sql leak SELECT * FROM users WHERE password=123');
            err.code = '57014';
            logger.error('db.timeout', {
                err,
                actor_role: 'SUPERADMIN',
            });
        });

        assert.equal(stdoutLines.length, 1);
        assert.equal(stderrLines.length, 1);

        const infoRec = records[0];
        assert.equal(infoRec.request_id, 'req-log-0001');
        assert.equal(infoRec.operation_id, '33333333-3333-4333-8333-333333333333');
        assert.equal(infoRec.password, '[REDACTED]');
        assert.equal(infoRec.authorization, '[REDACTED]');
        assert.equal(infoRec.cookie, '[REDACTED]');
        assert.equal(infoRec.public_code, '[REDACTED]');
        assert.equal(infoRec.email, '[REDACTED]');
        assert.equal(infoRec.phone_number, '[REDACTED]');
        assert.equal(infoRec.circular.self, '[CIRCULAR]');
        assert.equal(infoRec.msg.includes('secretpass'), false);
        assert.equal(infoRec.msg.includes('owner@example.com'), false);
        assert.equal(infoRec.msg.includes('xkeysib-'), false);
        assert.equal(infoRec.msg.includes('\n'), false);

        const errRec = records[1];
        assert.equal(errRec.err.code, '57014');
        assert.equal(JSON.stringify(errRec).includes('raw sql leak'), false);
        assert.equal(extractSafeErrorCode({ code: 'bad code!' }), null);
        assert.match(
            scrubSensitiveString('Header Bearer mySecretJwt123 and ak_ds_0123456789abcdef'),
            /Bearer \[REDACTED\].*\[REDACTED_TOKEN\]/
        );
        assert.deepEqual(sanitizeLogMeta(['ignored-array']), {});
    });

    it('requestLogger middleware menormalisasi X-Request-Id, memasking path sensitif, & mencatat http.request', async () => {
        assert.equal(sanitizeIncomingRequestId('client-req_01:abc'), 'client-req_01:abc');
        assert.notEqual(sanitizeIncomingRequestId('bad\r\nid'), 'bad\r\nid');
        assert.notEqual(sanitizeIncomingRequestId('short'), 'short');

        assert.equal(
            resolveSafeRequestPath({
                baseUrl: '/api/v1/public',
                route: { path: '/feedback-links/:code' },
                originalUrl: '/api/v1/public/feedback-links/SENSITIVE_QR_CODE?foo=bar',
            }),
            '/api/v1/public/feedback-links/:code'
        );
        assert.equal(
            resolveSafeRequestPath({
                originalUrl: '/api/v1/public/feedback-links/SENSITIVE_QR_CODE?secret=123',
            }),
            '/api/v1/public/feedback-links/[REDACTED]'
        );
        assert.equal(
            resolveSafeRequestPath({
                originalUrl: '/api/v1/public/feedback-links//SENSITIVE_QR_DOUBLE_SLASH',
            }),
            '/api/v1/public/feedback-links/[REDACTED]'
        );
        assert.equal(
            resolveSafeRequestPath({
                originalUrl: '/api/v1/public//feedback-links/SENSITIVE_QR_PREFIX_SLASH',
            }),
            '/api/v1/public/feedback-links/[REDACTED]'
        );
        assert.equal(
            resolveSafeRequestPath({
                originalUrl: '/api/v1/public/feedback%2dlinks/SECRET_QR_PCT2D',
            }),
            '/api/v1/public/feedback-links/[REDACTED]'
        );
        assert.equal(
            resolveSafeRequestPath({
                originalUrl: '/api/v1/auth/reset-password/rawResetToken1234567890abcdef',
            }),
            '[UNMATCHED_ROUTE]'
        );

        assert.deepEqual(
            resolveActorMeta({
                auth: { user: { id: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', role: 'SUPERADMIN' } },
            }),
            {
                auth_type: 'session',
                actor_role: 'SUPERADMIN',
                actor_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            }
        );

        const { logger, records } = createCaptureLogger('info');
        const mw = createRequestLoggerMiddleware({ logger });

        const req = {
            method: 'POST',
            headers: { 'x-request-id': 'req-client-998877' },
            baseUrl: '/api/v1/sales',
            route: { path: '/' },
        };
        const headersOut = {};
        const res = new EventEmitter();
        res.statusCode = 201;
        res.writableEnded = true;
        res.locals = {};
        res.setHeader = (k, v) => {
            headersOut[k.toLowerCase()] = v;
        };

        await new Promise((resolve) => {
            mw(req, res, () => {
                recordRequestOperationId('44444444-4444-4444-8444-444444444444');
                res.emit('finish');
                resolve();
            });
        });

        assert.equal(headersOut['x-request-id'], 'req-client-998877');
        assert.equal(records.length, 1);
        assert.equal(records[0].event, 'http.request');
        assert.equal(records[0].request_id, 'req-client-998877');
        assert.equal(records[0].operation_id, '44444444-4444-4444-8444-444444444444');
        assert.equal(records[0].status_code, 201);
        assert.equal(records[0].path, '/api/v1/sales');

        // [M-3] emit('close') di luar runWithRequestContext tetap membawa operation_id
        const abortReq = {
            method: 'POST',
            headers: { 'x-request-id': 'req-client-aborted1' },
            baseUrl: '/api/v1/sales',
            route: { path: '/' },
        };
        const abortRes = new EventEmitter();
        abortRes.statusCode = 200;
        abortRes.writableEnded = false;
        abortRes.locals = {};
        abortRes.setHeader = () => {};

        mw(abortReq, abortRes, () => {
            recordRequestOperationId('55555555-5555-4555-8555-555555555555');
        });
        abortRes.emit('close');

        const abortRecord = records.find((r) => r.request_id === 'req-client-aborted1');
        assert.ok(abortRecord);
        assert.equal(abortRecord.aborted, true);
        assert.equal(abortRecord.operation_id, '55555555-5555-4555-8555-555555555555');
    });

    it('createErrorHandler mencatat http.error terstruktur 5xx tanpa membocorkan raw error message di production', () => {
        const prevAppEnv = process.env.APP_ENV;
        const prevNodeEnv = process.env.NODE_ENV;
        process.env.APP_ENV = 'production';
        process.env.NODE_ENV = 'production';

        const { logger, records } = createCaptureLogger('info');
        const handler = createErrorHandler({ logger });

        try {
            let statusOut = null;
            let bodyOut = null;
            const err = new Error('SELECT password FROM users -- leaked detail');
            err.code = '57014';

            handler(
                err,
                { requestId: 'req-err-504', method: 'GET', originalUrl: '/api/v1/reports/financial-summary' },
                {
                    status: (code) => {
                        statusOut = code;
                        return {
                            json: (payload) => {
                                bodyOut = payload;
                            },
                        };
                    },
                },
                () => {}
            );

            assert.equal(statusOut, 504);
            assert.equal(bodyOut.status, 'error');
            assert.equal(records.length, 1);
            assert.equal(records[0].event, 'http.error');
            assert.equal(records[0].error_code, '57014');
            assert.equal(records[0].request_id, 'req-err-504');
            assert.equal(JSON.stringify(records[0]).includes('leaked detail'), false);

            const opErr = new AppError('Validasi gagal.', 400);
            handler(
                opErr,
                { requestId: 'req-err-400', method: 'POST', originalUrl: '/api/v1/auth/login' },
                {
                    status: () => ({ json: () => {} }),
                },
                () => {}
            );
            assert.equal(records.length, 1); // 4xx logged at debug, not emitted at info

            // [L-1] APP_ENV=dev juga tidak boleh menulis raw error message 500 ke http.error.msg
            process.env.APP_ENV = 'dev';
            process.env.NODE_ENV = 'development';
            handler(
                new Error('SQL syntax error near SELECT secret_col FROM users'),
                { requestId: 'req-dev-500', method: 'GET', originalUrl: '/api/v1/test' },
                { status: () => ({ json: () => {} }) },
                () => {}
            );
            const devLog = records.find((r) => r.request_id === 'req-dev-500');
            assert.ok(devLog);
            assert.equal(devLog.msg, 'Terjadi kesalahan internal pada server');
            assert.equal(JSON.stringify(devLog).includes('SELECT secret_col'), false);
        } finally {
            process.env.APP_ENV = prevAppEnv;
            process.env.NODE_ENV = prevNodeEnv;
        }
    });
});

describe('Slice 23 Unit: Health Endpoints & RateLimitStore.ping()', () => {
    it('rateLimitStore ping mendukung memory, upstash_rest, dan redis', async () => {
        const mem = createMemoryRateLimitStore();
        assert.equal((await mem.ping()).status, 'ok');
        await mem.close();

        const upstashOk = createUpstashRedisRateLimitStore({
            restUrl: 'https://demo.upstash.io',
            restToken: 'tok',
            fetchImpl: async () => ({
                ok: true,
                status: 200,
                json: async () => ({ result: 'PONG' }),
            }),
        });
        assert.equal((await upstashOk.ping()).store, 'upstash_rest');
        await upstashOk.close();

        const upstashFail = createUpstashRedisRateLimitStore({
            restUrl: 'https://demo.upstash.io',
            restToken: 'tok',
            fetchImpl: async () => {
                throw new Error('ECONNREFUSED');
            },
        });
        await assert.rejects(() => upstashFail.ping(), /ECONNREFUSED/);
        await upstashFail.close();

        const redisOk = createRedisRateLimitStore({
            client: { status: 'ready', ping: async () => 'PONG', eval: async () => [1, 1000] },
        });
        assert.equal((await redisOk.ping()).store, 'redis');
        await redisOk.close();
    });

    it('GET /health, /health/live, dan /health/ready menangani healthy, draining, DB error/timeout, degraded & fail_closed', async () => {
        let shuttingDown = false;
        let dbBehavior = async () => ({ rows: [{ ok: 1 }] });
        let storeBehavior = async () => ({ status: 'ok', store: 'upstash_rest', latency_ms: 2 });
        const dynamicRedisConfig = { failureMode: 'fallback_memory', commandTimeoutMs: 50 };

        const testApp = express();
        testApp.use(
            '/api/v1',
            createApiRouter({
                db: { query: (...args) => dbBehavior(...args) },
                rateLimitStore: {
                    type: 'upstash_rest',
                    ping: () => storeBehavior(),
                },
                redisConfig: dynamicRedisConfig,
                isShuttingDown: () => shuttingDown,
                healthCheckTimeoutMs: 60,
            })
        );

        const server = http.createServer(testApp);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

        try {
            const liveRes = await fetch(`${baseUrl}/health/live`);
            assert.equal(liveRes.status, 200);
            assert.equal(liveRes.headers.get('cache-control'), 'no-store');
            const liveJson = await liveRes.json();
            assert.equal(liveJson.data.status, 'ok');
            assert.equal(typeof liveJson.data.uptime_seconds, 'number');

            const readyRes = await fetch(`${baseUrl}/health/ready`);
            assert.equal(readyRes.status, 200);
            const readyJson = await readyRes.json();
            assert.equal(readyJson.data.status, 'ready');
            assert.equal(readyJson.data.checks.database.status, 'ok');
            assert.equal(readyJson.data.checks.rate_limit_store.status, 'ok');

            // Store fail under fallback_memory -> 200 degraded
            storeBehavior = async () => {
                throw new Error('upstash down secret://pw@host');
            };
            const degRes = await fetch(`${baseUrl}/health/ready`);
            assert.equal(degRes.status, 200);
            const degJson = await degRes.json();
            assert.equal(degJson.data.status, 'degraded');
            assert.equal(degJson.data.checks.rate_limit_store.status, 'degraded');
            assert.equal(JSON.stringify(degJson).includes('secret://'), false);

            // Store fail under fail_closed -> 503 not_ready
            dynamicRedisConfig.failureMode = 'fail_closed';
            const fcRes = await fetch(`${baseUrl}/health/ready`);
            assert.equal(fcRes.status, 503);
            assert.equal((await fcRes.json()).data.status, 'not_ready');

            // DB timeout -> 503 not_ready
            dynamicRedisConfig.failureMode = 'fallback_memory';
            storeBehavior = async () => ({ status: 'ok', store: 'upstash_rest', latency_ms: 1 });
            dbBehavior = () => new Promise(() => {});
            const timeoutRes = await fetch(`${baseUrl}/health/ready`);
            assert.equal(timeoutRes.status, 503);
            const timeoutJson = await timeoutRes.json();
            assert.equal(timeoutJson.data.status, 'not_ready');
            assert.equal(timeoutJson.data.checks.database.status, 'error');

            // Draining -> 503 draining & skips DB
            shuttingDown = true;
            const drainRes = await fetch(`${baseUrl}/health/ready`);
            assert.equal(drainRes.status, 503);
            const drainJson = await drainRes.json();
            assert.equal(drainJson.data.status, 'draining');
            assert.equal(drainJson.data.checks.database.status, 'skipped');
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    });
});

describe('Slice 23 Unit: Runtime LOG_LEVEL, Production Template & Backup/Security Helpers', () => {
    it('loadRuntimeConfig memvalidasi LOG_LEVEL dan .env.production.example lulus validateProductionRuntimeConfig', () => {
        const cfg = loadRuntimeConfig({ LOG_LEVEL: ' WARN ' });
        assert.equal(cfg.logLevel, 'warn');
        assert.throws(() => loadRuntimeConfig({ LOG_LEVEL: 'trace' }), /LOG_LEVEL/);

        const prodTemplatePath = path.resolve(__dirname, '../../.env.production.example');
        const parsedEnv = dotenv.parse(fs.readFileSync(prodTemplatePath, 'utf8'));
        const validated = validateProductionRuntimeConfig(parsedEnv);
        assert.equal(validated.runtimeConfig.isProd, true);
        assert.equal(validated.runtimeConfig.logLevel, 'info');
    });

    it('helper db-backup, db-restore-drill, dan check-secret-hygiene menegakkan batas keamanan', () => {
        assert.equal(sanitizePrefix('ak_bakery-daily'), 'ak_bakery-daily');
        assert.throws(() => sanitizePrefix('../etc/passwd'), /Prefix backup/);

        const pgEnv = buildPgEnv(
            {
                host: 'ep-example.neon.tech',
                port: 5432,
                database: 'ak_bakery',
                user: 'ak_user',
                password: 'pw',
                ssl: { rejectUnauthorized: true },
            },
            { APPDATA: 'C:\\Users\\demo\\AppData\\Roaming', SSL_CERT_FILE: '/etc/ssl/cert.pem' }
        );
        assert.equal(pgEnv.PGSSLMODE, 'verify-full');
        assert.equal(pgEnv.PGSSLROOTCERT, 'system');
        assert.equal(pgEnv.APPDATA, 'C:\\Users\\demo\\AppData\\Roaming');
        assert.equal(pgEnv.SSL_CERT_FILE, '/etc/ssl/cert.pem');
        assert.equal(pgEnv.PGPASSWORD, 'pw');

        const pgEnvCustomCert = buildPgEnv(
            { host: 'ep-example.neon.tech', port: 5432, database: 'ak_bakery', user: 'ak_user', ssl: { rejectUnauthorized: true } },
            { PGSSLROOTCERT: '/custom/ca.pem' }
        );
        assert.equal(pgEnvCustomCert.PGSSLROOTCERT, '/custom/ca.pem');

        assert.throws(
            () =>
                buildPgEnv({
                    host: 'ep-demo-pooler.ap-southeast-1.aws.neon.tech',
                    port: 5432,
                    database: 'ak_bakery',
                    user: 'ak_user',
                    ssl: { rejectUnauthorized: true },
                }),
            /-pooler\./
        );
        assert.equal(
            buildPgEnv({
                host: 'ep-demo.ap-southeast-1.aws.neon.tech',
                port: 5432,
                database: 'ak_bakery',
                user: 'ak_user',
                ssl: { rejectUnauthorized: true },
            }).PGHOST,
            'ep-demo.ap-southeast-1.aws.neon.tech'
        );

        assert.equal(parseRetentionDays('7'), 7);
        assert.throws(() => parseRetentionDays('0'), /retentionDays/);
        assert.throws(() => parseRetentionDays('14abc'), /retentionDays/);
        assert.throws(() => parseRetentionDays('-2'), /retentionDays/);

        let dumpCalled = false;
        assert.throws(
            () =>
                runBackup({
                    dbConfig: { host: '127.0.0.1', port: 5432, database: 'ak_bakery_test', user: 'u' },
                    retentionDays: 'bad',
                    execFileImpl: () => {
                        dumpCalled = true;
                    },
                }),
            /retentionDays/
        );
        assert.equal(dumpCalled, false);

        const failTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak-backup-fail-'));
        try {
            assert.throws(
                () =>
                    runBackup({
                        dbConfig: { host: '127.0.0.1', port: 5432, database: 'ak_bakery_test', user: 'u' },
                        outDir: failTmpDir,
                        retentionDays: 7,
                        execFileImpl: (_bin, args) => {
                            const fileIdx = args.indexOf('--file');
                            fs.writeFileSync(args[fileIdx + 1], 'partial-corrupt-dump');
                            throw new Error('pg_dump failed mid-stream');
                        },
                    }),
                /pg_dump failed/
            );
            assert.deepEqual(fs.readdirSync(failTmpDir), []);
        } finally {
            fs.rmSync(failTmpDir, { recursive: true, force: true });
        }

        assert.throws(() => validateTargetDatabaseName('postgres', 'ak_bakery_test'), /sistem/);
        assert.throws(() => validateTargetDatabaseName('ak_bakery_test', 'ak_bakery_test'), /sama/);
        assert.equal(validateTargetDatabaseName('ak_bakery_restore_drill', 'ak_bakery_test'), 'ak_bakery_restore_drill');

        assert.throws(
            () =>
                compareInventories(
                    { tables: ['a', 'b'], migrations: [], triggers: [], indexes: [], row_counts: { a: 1, b: 2 } },
                    { tables: ['a', 'b'], migrations: [], triggers: [], indexes: [], row_counts: { a: 1, b: 0 } }
                ),
            /row_counts/
        );

        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak-backup-test-'));
        try {
            const oldDump = path.join(tmpDir, 'ak_bakery_20250101_000000_aa11.dump');
            const oldManifest = path.join(tmpDir, 'ak_bakery_20250101_000000_aa11.manifest.json');
            const newDump = path.join(tmpDir, 'ak_bakery_20261206_000000_bb22.dump');
            fs.writeFileSync(oldDump, 'old');
            fs.writeFileSync(oldManifest, '{}');
            fs.writeFileSync(newDump, 'new');

            const oldDate = new Date(Date.now() - 20 * 86400 * 1000);
            fs.utimesSync(oldDump, oldDate, oldDate);

            const deleted = pruneExpiredBackups({ outDir: tmpDir, prefix: 'ak_bakery', retentionDays: 14 });
            assert.equal(deleted.includes('ak_bakery_20250101_000000_aa11.dump'), true);
            assert.equal(fs.existsSync(oldDump), false);
            assert.equal(fs.existsSync(oldManifest), false);
            assert.equal(fs.existsSync(newDump), true);
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }

        const pemHeader = ['-----BEGIN', 'PRIVATE', 'KEY-----'].join(' ');
        const leakDbHost = ['db', 'prod-cluster', 'net'].join('.');
        const mockFiles = {
            'backend/.env': '',
            'backend/backups/test.dump': '',
            'backend/.env.example': 'DATABASE_URL=postgresql://user:CHANGE_ME@127.0.0.1:5432/ak_bakery',
            'backend/src/leak.js':
                `const key = '${pemHeader}'; const d = '${'postgresql'}://realuser:realpass@${leakDbHost}:5432/prod';`,
            'backend/src/ds.js': `const t = 'ak_ds_${'a'.repeat(64)}';`,
        };
        const findings = scanTrackedFiles({
            files: Object.keys(mockFiles),
            readFile: (p) => mockFiles[p],
        });
        assert.equal(findings.some((f) => f.rule === 'forbidden_env_file'), true);
        assert.equal(findings.some((f) => f.rule === 'forbidden_artifact_ext'), true);
        assert.equal(findings.some((f) => f.rule === 'private_key_block'), true);
        assert.equal(findings.some((f) => f.rule === 'service_credential_token'), true);
        assert.equal(findings.some((f) => f.rule === 'remote_connection_secret'), true);
        assert.equal(findings.some((f) => f.file === 'backend/.env.example'), false);
    });

    it('AUD-M02: backend/src bebas dari pemanggilan console.* mentah', () => {
        const srcRoot = path.resolve(__dirname, '../../src');
        const offenders = [];

        function walk(dir) {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const fullPath = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    walk(fullPath);
                } else if (entry.name.endsWith('.js')) {
                    const content = fs.readFileSync(fullPath, 'utf8');
                    if (/\bconsole\.(?:log|info|warn|error|debug)\s*\(/.test(content)) {
                        offenders.push(path.relative(srcRoot, fullPath));
                    }
                }
            }
        }

        walk(srcRoot);
        assert.deepEqual(offenders, []);
    });
});
