const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { isProductionEnv } = require('../utils/env.util');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_TEST_ENV_FILE = path.join(BACKEND_ROOT, '.env.test.local');
const DEFAULT_APP_ENV_FILE = path.join(BACKEND_ROOT, '.env');
const FORBIDDEN_TEST_DATABASES = new Set(['postgres', 'template0', 'template1']);

function stripHostBrackets(host) {
    if (typeof host !== 'string') {
        return '';
    }
    return host.trim().replace(/^\[|\]$/g, '').trim();
}

function normalizeHost(host) {
    const cleaned = stripHostBrackets(host).toLowerCase();
    if (cleaned === 'localhost' || cleaned === '::1' || cleaned === '0:0:0:0:0:0:0:1') {
        return '127.0.0.1';
    }
    return cleaned;
}

function parseSslRejectUnauthorized(raw) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return true;
    }
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    throw new Error('TEST_DB_SSL_REJECT_UNAUTHORIZED harus bernilai "true" atau "false".');
}

function parseSslOption({ sslParam, sslRaw, sslRejectUnauthorizedRaw }) {
    const rejectUnauthorized = parseSslRejectUnauthorized(sslRejectUnauthorizedRaw);

    const normalizedRaw = typeof sslRaw === 'string' ? sslRaw.trim().toLowerCase() : '';
    if (normalizedRaw === 'true') {
        return { rejectUnauthorized };
    }
    if (normalizedRaw === 'false') {
        return false;
    }
    if (normalizedRaw) {
        throw new Error('TEST_DB_SSL harus bernilai "true" atau "false".');
    }

    const mode = typeof sslParam === 'string' ? sslParam.trim().toLowerCase() : '';
    if (mode === 'require' || mode === 'verify-ca' || mode === 'verify-full') {
        return { rejectUnauthorized };
    }
    return false;
}

function parseTestDatabaseUrl(rawUrl, { sslRaw, sslRejectUnauthorizedRaw } = {}) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
        throw new Error('TEST_DATABASE_URL wajib diisi secara eksplisit (tanpa fallback ke .env aplikasi).');
    }
    const trimmed = rawUrl.trim();
    if (/[\u0000\r\n]/.test(trimmed)) {
        throw new Error('TEST_DATABASE_URL tidak boleh mengandung karakter kontrol.');
    }

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error('Format TEST_DATABASE_URL tidak valid.');
    }

    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
        throw new Error('TEST_DATABASE_URL wajib menggunakan protokol postgres:// atau postgresql://.');
    }
    if (!parsed.hostname) {
        throw new Error('TEST_DATABASE_URL wajib mencantumkan hostname.');
    }

    const port = parsed.port ? Number.parseInt(parsed.port, 10) : 5432;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('Port pada TEST_DATABASE_URL harus berada di antara 1 dan 65535.');
    }

    const rawPath = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    if (!rawPath || rawPath.includes('/')) {
        throw new Error('TEST_DATABASE_URL wajib mencantumkan nama database uji yang valid.');
    }
    if (FORBIDDEN_TEST_DATABASES.has(rawPath.toLowerCase())) {
        throw new Error(`Database sistem "${rawPath}" dilarang digunakan sebagai TEST_DATABASE_URL.`);
    }

    const user = decodeURIComponent(parsed.username || '');
    if (!user) {
        throw new Error('TEST_DATABASE_URL wajib mencantumkan role/username non-superuser khusus uji.');
    }
    const password = decodeURIComponent(parsed.password || '');

    const ssl = parseSslOption({
        sslParam: parsed.searchParams.get('sslmode'),
        sslRaw,
        sslRejectUnauthorizedRaw,
    });

    return {
        source: 'TEST_DATABASE_URL',
        host: stripHostBrackets(parsed.hostname),
        port,
        database: rawPath,
        user,
        password,
        ssl,
    };
}

function extractAppDbIdentitiesFromEnv(envObj) {
    if (!envObj || typeof envObj !== 'object') {
        return [];
    }
    const identities = [];

    if (typeof envObj.DATABASE_URL === 'string' && envObj.DATABASE_URL.trim()) {
        try {
            const url = new URL(envObj.DATABASE_URL.trim());
            const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
            if (url.hostname && database && !database.includes('/')) {
                identities.push({
                    host: stripHostBrackets(url.hostname),
                    port: url.port ? Number.parseInt(url.port, 10) : 5432,
                    database,
                });
            }
        } catch {
            // Abaikan URL app env yang tidak valid saat membaca identitas pembanding
        }
    }

    if (envObj.DB_HOST?.trim() && envObj.DB_DATABASE?.trim()) {
        identities.push({
            host: stripHostBrackets(envObj.DB_HOST),
            port: Number.parseInt(envObj.DB_PORT || '5432', 10) || 5432,
            database: envObj.DB_DATABASE.trim(),
        });
    }

    return identities;
}

function readAppEnvDbIdentity(appEnvFile = DEFAULT_APP_ENV_FILE) {
    if (!appEnvFile || !fs.existsSync(appEnvFile)) {
        return null;
    }

    try {
        const parsedEnv = dotenv.parse(fs.readFileSync(appEnvFile, 'utf8'));
        const identities = extractAppDbIdentitiesFromEnv(parsedEnv);
        return identities[0] || null;
    } catch {
        return null;
    }
}

function loadTestEnvFile({ envFile = DEFAULT_TEST_ENV_FILE, targetEnv = process.env } = {}) {
    if (!envFile || !fs.existsSync(envFile)) {
        return { loaded: false, envFile };
    }

    const parsed = dotenv.parse(fs.readFileSync(envFile, 'utf8'));
    for (const [key, value] of Object.entries(parsed)) {
        if (targetEnv[key] === undefined) {
            targetEnv[key] = value;
        }
    }

    return { loaded: true, envFile };
}

function loadTestDatabaseConfig(env = process.env, { appDbIdentity } = {}) {
    if (isProductionEnv(env)) {
        throw new Error('TEST_DATABASE_URL dan test harness dilarang berjalan pada environment production.');
    }

    const config = parseTestDatabaseUrl(env.TEST_DATABASE_URL, {
        sslRaw: env.TEST_DB_SSL,
        sslRejectUnauthorizedRaw: env.TEST_DB_SSL_REJECT_UNAUTHORIZED,
    });

    const appIdentities = [];
    if (appDbIdentity !== undefined) {
        if (appDbIdentity) {
            appIdentities.push(appDbIdentity);
        }
    } else {
        const fileIdentity = readAppEnvDbIdentity();
        if (fileIdentity) {
            appIdentities.push(fileIdentity);
        }
        appIdentities.push(...extractAppDbIdentitiesFromEnv(env));
    }

    for (const candidate of appIdentities) {
        if (
            candidate &&
            normalizeHost(config.host) === normalizeHost(candidate.host) &&
            config.port === candidate.port &&
            config.database === candidate.database
        ) {
            throw new Error(
                `TEST_DATABASE_URL tidak boleh menunjuk ke database aplikasi (${config.host}:${config.port}/${config.database}).`
            );
        }
    }

    return config;
}

async function verifyTestDatabaseConnection(targetPool, expectedConfig) {
    const { rows } = await targetPool.query(`
        SELECT
            current_database() AS database,
            current_user AS username,
            inet_server_port() AS server_port,
            r.rolsuper AS is_superuser
        FROM pg_roles r
        WHERE r.rolname = current_user
    `);

    const info = rows[0];
    if (!info) {
        throw new Error('Gagal membaca identitas koneksi database uji.');
    }

    if (info.database !== expectedConfig.database) {
        throw new Error(
            `Target DB uji tidak cocok: koneksi ke "${info.database}", diharapkan "${expectedConfig.database}".`
        );
    }

    if (info.username !== expectedConfig.user) {
        throw new Error(
            `Role DB uji tidak cocok: koneksi sebagai "${info.username}", diharapkan "${expectedConfig.user}".`
        );
    }

    if (info.is_superuser !== false) {
        throw new Error(
            `Role DB uji "${info.username}" tidak boleh berstatus PostgreSQL superuser.`
        );
    }

    if (info.server_port !== null && Number(info.server_port) !== expectedConfig.port) {
        throw new Error(
            `Port DB uji tidak cocok: koneksi di ${info.server_port}, diharapkan ${expectedConfig.port}.`
        );
    }

    return {
        database: info.database,
        username: info.username,
        serverPort: info.server_port === null ? null : Number(info.server_port),
        isSuperuser: info.is_superuser,
    };
}

module.exports = {
    DEFAULT_TEST_ENV_FILE,
    DEFAULT_APP_ENV_FILE,
    FORBIDDEN_TEST_DATABASES,
    stripHostBrackets,
    normalizeHost,
    parseTestDatabaseUrl,
    extractAppDbIdentitiesFromEnv,
    readAppEnvDbIdentity,
    loadTestEnvFile,
    loadTestDatabaseConfig,
    verifyTestDatabaseConnection,
};
