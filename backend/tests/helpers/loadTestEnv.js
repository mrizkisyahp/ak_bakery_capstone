const {
    loadTestEnvFile,
    loadTestDatabaseConfig,
} = require('../../src/config/testDb.config');
const { isProductionEnv } = require('../../src/utils/env.util');

loadTestEnvFile();

if (isProductionEnv(process.env)) {
    throw new Error('Integration test dilarang berjalan pada environment production.');
}

const testDbConfig = loadTestDatabaseConfig(process.env);
process.env.AK_TEST_DB_MODE = '1';

const NON_DB_TEST_DEFAULTS = {
    APP_ENV: 'test',
    NODE_ENV: 'test',
    APP_DEBUG: 'false',
    CORS_ORIGIN: 'http://localhost:3000',
    TRUST_PROXY: '0',
    SESSION_COOKIE_NAME: 'ak_session',
    SESSION_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    COOKIE_SAME_SITE: 'lax',
    AUTH_RATE_LIMIT_WINDOW_MS: '900000',
    AUTH_RATE_LIMIT_MAX: '10',
    AUTH_RATE_LIMIT_IP_MAX: '50',
    MAIL_PROVIDER: 'outbox',
    MEDIA_PROVIDER: 'memory',
    RATE_LIMIT_STORE: 'memory',
};

for (const [key, value] of Object.entries(NON_DB_TEST_DEFAULTS)) {
    if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = value;
    }
}

module.exports = { testDbConfig };
