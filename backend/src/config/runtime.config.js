const { parseDatabaseConfig } = require('./db');
const { loadAuthConfig } = require('./auth.config');
const { loadMailConfig } = require('./mail.config');
const { loadAiConfig } = require('./ai.config');
const { loadFeedbackConfig } = require('./feedback.config');
const { loadDsConfig } = require('./ds.config');
const { loadRedisConfig } = require('./redis.config');
const { normalizeEnvValue, isProductionEnv } = require('../utils/env.util');
const { parseLogLevel, resolveDefaultLogLevel } = require('../utils/logger.util');

function parseBoundedInt(raw, fallback, { name, min, max }) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return fallback;
    }
    const str = String(raw).trim();
    if (!/^\d+$/.test(str)) {
        throw new Error(`${name} harus berupa bilangan bulat ${min}-${max}.`);
    }
    const value = Number.parseInt(str, 10);
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${name} harus berada di antara ${min} dan ${max}.`);
    }
    return value;
}

function parseStrictOptionalBoolean(raw, fallback, name) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return fallback;
    }
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    throw new Error(`${name} harus bernilai "true" atau "false".`);
}

function loadRuntimeConfig(env = process.env) {
    const appEnv = normalizeEnvValue(env.APP_ENV);
    const nodeEnv = normalizeEnvValue(env.NODE_ENV);
    const isProd = isProductionEnv(env);

    if (
        isProd &&
        ((appEnv && appEnv !== 'production') || (nodeEnv && nodeEnv !== 'production'))
    ) {
        throw new Error('APP_ENV dan NODE_ENV bertentangan.');
    }
    const rawPort = env.PORT !== undefined && String(env.PORT).trim() !== ''
        ? env.PORT
        : env.APP_PORT;
    const port = parseBoundedInt(rawPort, 5000, {
        name: 'PORT/APP_PORT',
        min: 1,
        max: 65535,
    });

    const host = env.HOST === undefined || env.HOST === null || String(env.HOST).trim() === ''
        ? '0.0.0.0'
        : String(env.HOST).trim();
    if (/[\u0000\r\n\s]/.test(host)) {
        throw new Error('HOST mengandung karakter yang tidak valid.');
    }

    const shutdownTimeoutMs = parseBoundedInt(env.SHUTDOWN_TIMEOUT_MS, 10000, {
        name: 'SHUTDOWN_TIMEOUT_MS',
        min: 1000,
        max: 60000,
    });

    const appDebug = parseStrictOptionalBoolean(env.APP_DEBUG, false, 'APP_DEBUG');
    const logLevel =
        env.LOG_LEVEL !== undefined && env.LOG_LEVEL !== null && String(env.LOG_LEVEL).trim() !== ''
            ? parseLogLevel(env.LOG_LEVEL)
            : resolveDefaultLogLevel(env);

    return {
        appEnv,
        nodeEnv,
        isProd,
        port,
        host,
        shutdownTimeoutMs,
        appDebug,
        logLevel,
    };
}

function validateProductionRuntimeConfig(env = process.env) {
    const runtimeConfig = loadRuntimeConfig(env);
    const dbConfig = parseDatabaseConfig(env);
    const authConfig = loadAuthConfig(env);
    const mailConfig = loadMailConfig(env);
    const aiConfig = loadAiConfig(env);
    const feedbackConfig = loadFeedbackConfig(env);
    const dsConfig = loadDsConfig(env);
    const redisConfig = loadRedisConfig(env);

    if (runtimeConfig.isProd) {
        if (runtimeConfig.appDebug) {
            throw new Error('APP_DEBUG wajib "false" pada environment production.');
        }

        if (!dbConfig.ssl || dbConfig.ssl.rejectUnauthorized !== true) {
            throw new Error(
                'Koneksi database production wajib mengaktifkan SSL dengan verifikasi sertifikat (DB_SSL_REJECT_UNAUTHORIZED="true").'
            );
        }

        if (!dbConfig.password) {
            throw new Error('Password database wajib diisi pada environment production.');
        }

        if (authConfig.trustProxy < 1) {
            throw new Error('TRUST_PROXY wajib >= 1 pada environment production.');
        }

        if (authConfig.proxySharedSecret && authConfig.proxySharedSecret.length < 32) {
            throw new Error('PROXY_SHARED_SECRET wajib minimal 32 karakter pada environment production.');
        }

        if (authConfig.trustProxy >= 2 && !authConfig.proxySharedSecret) {
            throw new Error(
                'TRUST_PROXY >= 2 pada environment production wajib disertai PROXY_SHARED_SECRET minimal 32 karakter agar X-Forwarded-For tidak dapat dipalsukan via akses langsung.'
            );
        }

        for (const origin of authConfig.corsOrigins) {
            if (!origin.startsWith('https://') || origin.includes('*')) {
                throw new Error(`CORS_ORIGIN wajib menggunakan https tanpa wildcard pada environment production: "${origin}".`);
            }
        }

        if (redisConfig.store === 'memory') {
            throw new Error('Rate limiter memory dilarang pada environment production.');
        }

        const mediaProvider = normalizeEnvValue(env.MEDIA_PROVIDER);
        if (mediaProvider === 'memory') {
            throw new Error('MEDIA_PROVIDER="memory" dilarang pada environment production.');
        }
        if (mediaProvider && mediaProvider !== 'cloudinary') {
            throw new Error('MEDIA_PROVIDER harus bernilai "cloudinary" pada environment production.');
        }
        for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) {
            if (!String(env[key] || '').trim()) {
                throw new Error(`${key} wajib diisi pada environment production.`);
            }
        }

        if (!aiConfig.cronSecret || aiConfig.cronSecret.length < 32) {
            throw new Error('SYNC_JOB_CRON_SECRET wajib diisi minimal 32 karakter pada environment production.');
        }

        if (aiConfig.baseUrl) {
            if (!aiConfig.baseUrl.startsWith('https://')) {
                throw new Error('AI_SERVICE_BASE_URL wajib menggunakan protokol https pada environment production.');
            }
            if (!aiConfig.apiKey) {
                throw new Error('AI_SERVICE_API_KEY wajib diisi saat AI_SERVICE_BASE_URL aktif di production.');
            }
        }

        if (dsConfig.baseUrl) {
            if (!dsConfig.baseUrl.startsWith('https://')) {
                throw new Error('DS_SERVICE_BASE_URL wajib menggunakan protokol https pada environment production.');
            }
            if (!dsConfig.apiKey) {
                throw new Error('DS_SERVICE_API_KEY wajib diisi saat DS_SERVICE_BASE_URL aktif di production.');
            }
        }
    }

    return {
        runtimeConfig,
        dbConfig,
        authConfig,
        mailConfig,
        aiConfig,
        feedbackConfig,
        dsConfig,
        redisConfig,
    };
}

module.exports = {
    loadRuntimeConfig,
    validateProductionRuntimeConfig,
};
