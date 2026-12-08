const DEFAULT_FORECAST_TIMEOUT_MS = 15000;
const DEFAULT_CREDENTIAL_TTL_DAYS = 90;
const MAX_CREDENTIAL_TTL_DAYS = 365;
const DEFAULT_DS_RATE_LIMIT_WINDOW_MS = 60000;
const DEFAULT_DS_RATE_LIMIT_MAX = 120;
const DEFAULT_DS_RATE_LIMIT_IP_MAX = 240;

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

function normalizeDsBaseUrl(raw) {
    if (raw === undefined || raw === null) {
        return '';
    }
    const trimmed = String(raw).trim();
    if (!trimmed) {
        return '';
    }
    if (trimmed.includes('\0')) {
        throw new Error('DS_SERVICE_BASE_URL tidak boleh mengandung karakter NUL.');
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error(`DS_SERVICE_BASE_URL tidak valid: "${trimmed}".`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('DS_SERVICE_BASE_URL wajib menggunakan protokol http atau https.');
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error('DS_SERVICE_BASE_URL tidak boleh mengandung kredensial, query, atau fragment.');
    }
    return trimmed.replace(/\/+$/, '');
}

function normalizeSecret(raw, name) {
    if (raw === undefined || raw === null) {
        return '';
    }
    const str = String(raw).trim();
    if (str.includes('\0')) {
        throw new Error(`${name} tidak boleh mengandung karakter NUL.`);
    }
    return str;
}

function loadDsConfig(env = process.env) {
    const baseUrl = normalizeDsBaseUrl(env.DS_SERVICE_BASE_URL);
    const apiKey = normalizeSecret(env.DS_SERVICE_API_KEY, 'DS_SERVICE_API_KEY');
    const forecastTimeoutMs = parseBoundedInt(
        env.DS_SERVICE_FORECAST_TIMEOUT_MS,
        DEFAULT_FORECAST_TIMEOUT_MS,
        { name: 'DS_SERVICE_FORECAST_TIMEOUT_MS', min: 500, max: 60000 }
    );
    const credentialMaxTtlDays = parseBoundedInt(
        env.DS_CREDENTIAL_MAX_TTL_DAYS,
        MAX_CREDENTIAL_TTL_DAYS,
        { name: 'DS_CREDENTIAL_MAX_TTL_DAYS', min: 1, max: 365 }
    );
    const credentialDefaultTtlDays = parseBoundedInt(
        env.DS_CREDENTIAL_DEFAULT_TTL_DAYS,
        DEFAULT_CREDENTIAL_TTL_DAYS,
        { name: 'DS_CREDENTIAL_DEFAULT_TTL_DAYS', min: 1, max: 365 }
    );
    if (credentialDefaultTtlDays > credentialMaxTtlDays) {
        throw new Error('DS_CREDENTIAL_DEFAULT_TTL_DAYS tidak boleh melebihi DS_CREDENTIAL_MAX_TTL_DAYS.');
    }
    const rateLimitWindowMs = parseBoundedInt(
        env.DS_RATE_LIMIT_WINDOW_MS,
        DEFAULT_DS_RATE_LIMIT_WINDOW_MS,
        { name: 'DS_RATE_LIMIT_WINDOW_MS', min: 1000, max: 3600000 }
    );
    const rateLimitMax = parseBoundedInt(
        env.DS_RATE_LIMIT_MAX,
        DEFAULT_DS_RATE_LIMIT_MAX,
        { name: 'DS_RATE_LIMIT_MAX', min: 1, max: 10000 }
    );
    const rateLimitIpMax = parseBoundedInt(
        env.DS_RATE_LIMIT_IP_MAX,
        DEFAULT_DS_RATE_LIMIT_IP_MAX,
        { name: 'DS_RATE_LIMIT_IP_MAX', min: 1, max: 20000 }
    );

    return {
        baseUrl,
        apiKey,
        forecastTimeoutMs,
        credentialDefaultTtlDays,
        credentialMaxTtlDays,
        rateLimitWindowMs,
        rateLimitMax,
        rateLimitIpMax,
    };
}

module.exports = {
    DEFAULT_FORECAST_TIMEOUT_MS,
    DEFAULT_CREDENTIAL_TTL_DAYS,
    MAX_CREDENTIAL_TTL_DAYS,
    DEFAULT_DS_RATE_LIMIT_WINDOW_MS,
    DEFAULT_DS_RATE_LIMIT_MAX,
    DEFAULT_DS_RATE_LIMIT_IP_MAX,
    loadDsConfig,
};
