const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { parseDatabaseConfig, parsePoolerMode, createDbPool } = require('../../src/config/db');
const errorHandler = require('../../src/middlewares/error.middleware');

function createMockRes() {
    const out = { statusCode: null, body: null };
    return {
        out,
        status(code) {
            out.statusCode = code;
            return this;
        },
        json(payload) {
            out.body = payload;
            return this;
        },
    };
}

describe('Database Pool/Query Timeouts & Error Mapping Unit Tests', () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
        process.env = { ...originalEnv };
    });

    it('parsePoolerMode mendeteksi -pooler. pada mode auto dan menolak nilai invalid', () => {
        assert.equal(parsePoolerMode('auto', 'ep-xyz-pooler.ap-southeast-1.aws.neon.tech'), 'transaction');
        assert.equal(parsePoolerMode(undefined, 'ep-xyz-pooler.ap-southeast-1.aws.neon.tech'), 'transaction');
        assert.equal(parsePoolerMode('auto', 'ep-xyz.ap-southeast-1.aws.neon.tech'), 'direct');
        assert.equal(parsePoolerMode('transaction', '127.0.0.1'), 'transaction');
        assert.equal(parsePoolerMode('direct', 'ep-xyz-pooler.aws.neon.tech'), 'direct');
        assert.throws(() => parsePoolerMode('invalid', '127.0.0.1'), /DB_POOLER_MODE/);
    });

    it('parseDatabaseConfig memvalidasi default & batas timeout DB serta menolak query_timeout < statement_timeout', () => {
        const defaultCfg = parseDatabaseConfig({
            AK_TEST_DB_MODE: '0',
            DATABASE_URL: 'postgresql://user:pass@ep-demo.aws.neon.tech:5432/ak_bakery?sslmode=require',
        });
        assert.equal(defaultCfg.connectionTimeoutMillis, 10000);
        assert.equal(defaultCfg.idleTimeoutMillis, 30000);
        assert.equal(defaultCfg.statementTimeoutMs, 15000);
        assert.equal(defaultCfg.queryTimeoutMs, 20000);
        assert.equal(defaultCfg.idleInTransactionTimeoutMs, 30000);
        assert.equal(defaultCfg.poolerMode, 'direct');

        const pooledCfg = parseDatabaseConfig({
            AK_TEST_DB_MODE: '0',
            DATABASE_URL: 'postgresql://user:pass@ep-demo-pooler.aws.neon.tech:5432/ak_bakery?sslmode=require',
            DB_STATEMENT_TIMEOUT_MS: '8000',
            DB_QUERY_TIMEOUT_MS: '12000',
            DB_CONNECTION_TIMEOUT_MS: '5000',
            DB_IDLE_TIMEOUT_MS: '15000',
            DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: '20000',
        });
        assert.equal(pooledCfg.poolerMode, 'transaction');
        assert.equal(pooledCfg.statementTimeoutMs, 8000);
        assert.equal(pooledCfg.queryTimeoutMs, 12000);
        assert.equal(pooledCfg.connectionTimeoutMillis, 5000);
        assert.equal(pooledCfg.idleTimeoutMillis, 15000);
        assert.equal(pooledCfg.idleInTransactionTimeoutMs, 20000);

        assert.throws(
            () =>
                parseDatabaseConfig({
                    AK_TEST_DB_MODE: '0',
                    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/ak_bakery',
                    DB_STATEMENT_TIMEOUT_MS: '15000',
                    DB_QUERY_TIMEOUT_MS: '10000',
                }),
            /DB_QUERY_TIMEOUT_MS tidak boleh lebih kecil/
        );

        assert.throws(
            () =>
                parseDatabaseConfig({
                    AK_TEST_DB_MODE: '0',
                    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/ak_bakery',
                    DB_STATEMENT_TIMEOUT_MS: '200',
                }),
            /DB_STATEMENT_TIMEOUT_MS/
        );
    });

    it('errorHandler memetakan PG 57014, PG 55P03, Query read timeout, dan connect timeout secara aman di production', () => {
        process.env.APP_ENV = 'production';
        process.env.NODE_ENV = 'production';
        process.env.APP_DEBUG = 'false';

        const stmtTimeoutErr = Object.assign(new Error('canceling statement due to statement timeout'), {
            code: '57014',
        });
        const res1 = createMockRes();
        errorHandler(stmtTimeoutErr, {}, res1, () => {});
        assert.equal(res1.out.statusCode, 504);
        assert.equal(res1.out.body.status, 'error');
        assert.match(res1.out.body.message, /melewati batas waktu/i);
        assert.equal(res1.out.body.stack, undefined);

        const lockTimeoutErr = Object.assign(new Error('canceling statement due to lock timeout'), {
            code: '55P03',
        });
        const res2 = createMockRes();
        errorHandler(lockTimeoutErr, {}, res2, () => {});
        assert.equal(res2.out.statusCode, 503);
        assert.match(res2.out.body.message, /permintaan lain/i);

        const readTimeoutErr = new Error('Query read timeout');
        const res3 = createMockRes();
        errorHandler(readTimeoutErr, {}, res3, () => {});
        assert.equal(res3.out.statusCode, 504);
        assert.match(res3.out.body.message, /melewati batas waktu/i);

        const poolConnTimeoutErr = new Error('timeout exceeded when trying to connect');
        const res4 = createMockRes();
        errorHandler(poolConnTimeoutErr, {}, res4, () => {});
        assert.equal(res4.out.statusCode, 503);
        assert.match(res4.out.body.message, /Koneksi ke database/i);

        const idleInTxErr = Object.assign(new Error('idle-in-transaction timeout'), {
            code: '25P03',
        });
        const res5 = createMockRes();
        errorHandler(idleInTxErr, {}, res5, () => {});
        assert.equal(res5.out.statusCode, 504);
        assert.match(res5.out.body.message, /batas waktu diam/i);
        assert.equal(res5.out.body.stack, undefined);

        const explicitStatusErr = Object.assign(new Error('Client error with pg code'), {
            status: 400,
            code: '57014',
        });
        const res6 = createMockRes();
        errorHandler(explicitStatusErr, {}, res6, () => {});
        assert.equal(res6.out.statusCode, 400);
        assert.equal(res6.out.body.message, 'Request tidak valid.');
    });

    it('[H-3] createDbPool tidak melempar error di fallback/else saat DB_POOLER_MODE invalid & mendeteksi -pooler. dari DATABASE_URL', async () => {
        const poolInvalidMode = createDbPool({
            AK_TEST_DB_MODE: '0',
            DATABASE_URL: 'postgresql://user:pass@ep-demo-pooler.aws.neon.tech:5432/ak_bakery?sslmode=require',
            DB_POOLER_MODE: 'invalid_mode',
        });
        const poolElseFallback = createDbPool({
            AK_TEST_DB_MODE: '0',
            DB_POOLER_MODE: 'invalid_mode',
        });
        const poolPooledTimeoutCatch = createDbPool({
            AK_TEST_DB_MODE: '0',
            DATABASE_URL: 'postgresql://user:pass@ep-demo-pooler.aws.neon.tech:5432/ak_bakery?sslmode=require',
            DB_STATEMENT_TIMEOUT_MS: '15000',
            DB_QUERY_TIMEOUT_MS: '10000',
        });

        try {
            assert.equal(poolInvalidMode.options.statement_timeout, undefined);
            assert.equal(poolPooledTimeoutCatch.options.statement_timeout, undefined);
            assert.equal(poolElseFallback.options.statement_timeout, 15000);
        } finally {
            await Promise.all([
                poolInvalidMode.end(),
                poolElseFallback.end(),
                poolPooledTimeoutCatch.end(),
            ]);
        }
    });
});
