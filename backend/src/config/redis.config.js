const { isProductionEnv } = require('../utils/env.util');

const DEFAULT_RATE_LIMIT_KEY_PREFIX = 'ak_bakery:rl';
const DEFAULT_REDIS_COMMAND_TIMEOUT_MS = 2000;
const DEFAULT_REDIS_PORT = 6379;

const ALLOWED_STORES = Object.freeze(['auto', 'memory', 'upstash_rest', 'redis']);
const ALLOWED_FAILURE_MODES = Object.freeze(['fallback_memory', 'fail_closed']);
const KEY_PREFIX_REGEX = /^[A-Za-z0-9:_-]{1,64}$/;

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

function normalizeControlFreeString(raw, name) {
    if (raw === undefined || raw === null) {
        return '';
    }
    const str = String(raw).trim();
    if (/[\u0000\r\n]/.test(str)) {
        throw new Error(`${name} mengandung karakter kontrol yang tidak diizinkan.`);
    }
    return str;
}

function normalizeUpstashUrl(raw, { isProd }) {
    const trimmed = normalizeControlFreeString(raw, 'UPSTASH_REDIS_REST_URL');
    if (!trimmed) {
        throw new Error('UPSTASH_REDIS_REST_URL wajib diisi saat menggunakan store upstash_rest.');
    }

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error('UPSTASH_REDIS_REST_URL tidak valid.');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('UPSTASH_REDIS_REST_URL wajib menggunakan protokol http atau https.');
    }
    if (isProd && parsed.protocol !== 'https:') {
        throw new Error('UPSTASH_REDIS_REST_URL wajib menggunakan protokol https pada environment production.');
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error('UPSTASH_REDIS_REST_URL tidak boleh mengandung kredensial, query, atau fragment.');
    }

    return trimmed.replace(/\/+$/, '');
}

function parseRedisConnection(env, { isProd }) {
    const redisUrl = normalizeControlFreeString(env.REDIS_URL, 'REDIS_URL');
    const host = normalizeControlFreeString(env.REDIS_HOST, 'REDIS_HOST');
    const password = normalizeControlFreeString(env.REDIS_PASSWORD, 'REDIS_PASSWORD');

    if (redisUrl) {
        let parsed;
        try {
            parsed = new URL(redisUrl);
        } catch {
            throw new Error('REDIS_URL tidak valid.');
        }

        if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
            throw new Error('REDIS_URL wajib menggunakan protokol redis:// atau rediss://.');
        }
        if (!parsed.hostname) {
            throw new Error('REDIS_URL harus mencantumkan hostname.');
        }

        const isRediss = parsed.protocol === 'rediss:';
        const tls = parseStrictOptionalBoolean(env.REDIS_TLS, isRediss, 'REDIS_TLS');

        const urlPassword = parsed.password ? decodeURIComponent(parsed.password) : '';

        if (!isRediss && tls && isProd) {
            throw new Error('REDIS_URL wajib menggunakan protokol rediss:// pada environment production.');
        }
        if (isProd && !tls) {
            throw new Error('Koneksi Redis production wajib mengaktifkan TLS (rediss:// atau REDIS_TLS="true").');
        }
        if (isProd && !urlPassword && !password) {
            throw new Error('REDIS_URL atau REDIS_PASSWORD wajib menyertakan password pada environment production.');
        }

        const port = parsed.port
            ? parseBoundedInt(parsed.port, DEFAULT_REDIS_PORT, { name: 'REDIS_URL port', min: 1, max: 65535 })
            : DEFAULT_REDIS_PORT;

        return {
            redisUrl,
            host: parsed.hostname.replace(/^\[|\]$/g, ''),
            port,
            password: urlPassword || password,
            hasUrlPassword: Boolean(urlPassword),
            tls,
        };
    }

    if (!host) {
        throw new Error('REDIS_URL atau REDIS_HOST wajib diisi saat menggunakan store redis.');
    }
    if (/\s/.test(host)) {
        throw new Error('REDIS_HOST tidak boleh mengandung spasi.');
    }

    const port = parseBoundedInt(env.REDIS_PORT, DEFAULT_REDIS_PORT, {
        name: 'REDIS_PORT',
        min: 1,
        max: 65535,
    });
    const tls = parseStrictOptionalBoolean(env.REDIS_TLS, isProd, 'REDIS_TLS');

    if (isProd && !tls) {
        throw new Error('REDIS_TLS wajib "true" pada environment production.');
    }
    if (isProd && !password) {
        throw new Error('REDIS_PASSWORD wajib diisi pada environment production.');
    }

    return {
        redisUrl: '',
        host,
        port,
        password,
        tls,
    };
}

function loadRedisConfig(env = process.env) {
    const isProd = isProductionEnv(env);

    const requestedStoreRaw = normalizeControlFreeString(env.RATE_LIMIT_STORE, 'RATE_LIMIT_STORE').toLowerCase();
    const requestedStore = requestedStoreRaw || 'auto';
    if (!ALLOWED_STORES.includes(requestedStore)) {
        throw new Error(
            `RATE_LIMIT_STORE harus salah satu dari: ${ALLOWED_STORES.join(', ')}.`
        );
    }

    const upstashUrlRaw = normalizeControlFreeString(env.UPSTASH_REDIS_REST_URL, 'UPSTASH_REDIS_REST_URL');
    const upstashTokenRaw = normalizeControlFreeString(env.UPSTASH_REDIS_REST_TOKEN, 'UPSTASH_REDIS_REST_TOKEN');
    const redisUrlRaw = normalizeControlFreeString(env.REDIS_URL, 'REDIS_URL');
    const redisHostRaw = normalizeControlFreeString(env.REDIS_HOST, 'REDIS_HOST');

    let store = requestedStore;
    if (store === 'auto') {
        if (upstashUrlRaw || upstashTokenRaw) {
            store = 'upstash_rest';
        } else if (redisUrlRaw || redisHostRaw) {
            store = 'redis';
        } else {
            store = 'memory';
        }
    }

    if (isProd && store === 'memory') {
        throw new Error(
            'RATE_LIMIT_STORE="memory" tidak diizinkan pada environment production. Gunakan Upstash Redis (UPSTASH_REDIS_REST_*) atau Redis TLS (REDIS_URL/REDIS_HOST).'
        );
    }

    const keyPrefixRaw = normalizeControlFreeString(env.RATE_LIMIT_KEY_PREFIX, 'RATE_LIMIT_KEY_PREFIX');
    const keyPrefix = keyPrefixRaw || DEFAULT_RATE_LIMIT_KEY_PREFIX;
    if (!KEY_PREFIX_REGEX.test(keyPrefix)) {
        throw new Error('RATE_LIMIT_KEY_PREFIX hanya boleh berisi huruf, angka, ":", "_", atau "-" (maks 64 karakter).');
    }

    const commandTimeoutMs = parseBoundedInt(
        env.REDIS_COMMAND_TIMEOUT_MS,
        DEFAULT_REDIS_COMMAND_TIMEOUT_MS,
        { name: 'REDIS_COMMAND_TIMEOUT_MS', min: 200, max: 15000 }
    );

    const failureModeRaw = normalizeControlFreeString(env.RATE_LIMIT_FAILURE_MODE, 'RATE_LIMIT_FAILURE_MODE').toLowerCase();
    const failureMode = failureModeRaw || 'fallback_memory';
    if (!ALLOWED_FAILURE_MODES.includes(failureMode)) {
        throw new Error(
            `RATE_LIMIT_FAILURE_MODE harus salah satu dari: ${ALLOWED_FAILURE_MODES.join(', ')}.`
        );
    }

    let upstashRestUrl = '';
    let upstashRestToken = '';
    let redisUrl = '';
    let host = '';
    let port = DEFAULT_REDIS_PORT;
    let password = '';
    let hasUrlPassword = false;
    let tls = false;

    if (store === 'upstash_rest') {
        upstashRestUrl = normalizeUpstashUrl(upstashUrlRaw, { isProd });
        upstashRestToken = upstashTokenRaw;
        if (!upstashRestToken) {
            throw new Error('UPSTASH_REDIS_REST_TOKEN wajib diisi saat menggunakan store upstash_rest.');
        }
    } else if (store === 'redis') {
        const parsed = parseRedisConnection(env, { isProd });
        redisUrl = parsed.redisUrl;
        host = parsed.host;
        port = parsed.port;
        password = parsed.password;
        hasUrlPassword = Boolean(parsed.hasUrlPassword);
        tls = parsed.tls;
    }

    return {
        isProd,
        store,
        keyPrefix,
        commandTimeoutMs,
        failureMode,
        upstashRestUrl,
        upstashRestToken,
        redisUrl,
        host,
        port,
        password,
        hasUrlPassword,
        tls,
    };
}

module.exports = {
    ALLOWED_STORES,
    ALLOWED_FAILURE_MODES,
    DEFAULT_RATE_LIMIT_KEY_PREFIX,
    DEFAULT_REDIS_COMMAND_TIMEOUT_MS,
    DEFAULT_REDIS_PORT,
    loadRedisConfig,
};
