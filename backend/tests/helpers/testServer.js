const { testDbConfig } = require('./loadTestEnv');
const http = require('node:http');
const { Pool } = require('pg');
const app = require('../../src/app');
const { pool, validateDatabaseConfig } = require('../../src/config/db');
const { verifyTestDatabaseConnection } = require('../../src/config/testDb.config');
const { isProductionEnv } = require('../../src/utils/env.util');

async function assertSafeTestTarget() {
    if (isProductionEnv(process.env)) {
        throw new Error('Integration test dilarang berjalan saat production');
    }

    validateDatabaseConfig();
    return verifyTestDatabaseConnection(pool, testDbConfig);
}

function createTestPool({
    applicationName,
    max = 10,
    connectionTimeoutMillis = 5000,
    queryTimeout = 5000,
    statementTimeout = 5000,
    idleInTransactionSessionTimeout = 5000,
} = {}) {
    const testPool = new Pool({
        host: testDbConfig.host,
        port: testDbConfig.port,
        database: testDbConfig.database,
        user: testDbConfig.user,
        password: testDbConfig.password,
        ssl: testDbConfig.ssl,
        max,
        connectionTimeoutMillis,
        query_timeout: queryTimeout,
        statement_timeout: statementTimeout,
        idle_in_transaction_session_timeout: idleInTransactionSessionTimeout,
        ...(applicationName ? { application_name: applicationName } : {}),
    });
    testPool.on('error', () => {});
    return testPool;
}

async function startTestServer(targetApp = app) {
    const dbInfo = await assertSafeTestTarget();

    if (typeof targetApp.init === 'function') {
        await targetApp.init();
    }

    const server = http.createServer(targetApp);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    async function close() {
        await new Promise((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
            server.closeIdleConnections?.();
        });
    }

    return { baseUrl, dbInfo, close };
}

module.exports = {
    startTestServer,
    pool,
    createTestPool,
    assertSafeTestTarget,
    testDbConfig,
};
