const DEFAULT_SYNC_TIMEOUT_MS = 12000;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_LEASE_MS = 30000;
const DEFAULT_RETRY_DELAYS_SECONDS = Object.freeze([5, 15, 45, 120]);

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

function normalizeAiBaseUrl(raw) {
    if (raw === undefined || raw === null) {
        return '';
    }
    const trimmed = String(raw).trim();
    if (!trimmed) {
        return '';
    }
    if (trimmed.includes('\0')) {
        throw new Error('AI_SERVICE_BASE_URL tidak boleh mengandung karakter NUL.');
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error(`AI_SERVICE_BASE_URL tidak valid: "${trimmed}".`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('AI_SERVICE_BASE_URL wajib menggunakan protokol http atau https.');
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error('AI_SERVICE_BASE_URL tidak boleh mengandung kredensial, query, atau fragment.');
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

function loadAiConfig(env = process.env) {
    const baseUrl = normalizeAiBaseUrl(env.AI_SERVICE_BASE_URL);
    const apiKey = normalizeSecret(env.AI_SERVICE_API_KEY, 'AI_SERVICE_API_KEY');
    const syncTimeoutMs = parseBoundedInt(
        env.AI_SERVICE_SYNC_TIMEOUT_MS,
        DEFAULT_SYNC_TIMEOUT_MS,
        { name: 'AI_SERVICE_SYNC_TIMEOUT_MS', min: 500, max: 60000 }
    );
    const maxAttempts = parseBoundedInt(
        env.SYNC_JOB_MAX_ATTEMPTS,
        DEFAULT_MAX_ATTEMPTS,
        { name: 'SYNC_JOB_MAX_ATTEMPTS', min: 1, max: 20 }
    );
    const leaseMs = parseBoundedInt(env.SYNC_JOB_LEASE_MS, DEFAULT_LEASE_MS, {
        name: 'SYNC_JOB_LEASE_MS',
        min: 1000,
        max: 300000,
    });
    if (leaseMs <= syncTimeoutMs) {
        throw new Error('SYNC_JOB_LEASE_MS harus lebih besar dari AI_SERVICE_SYNC_TIMEOUT_MS.');
    }
    const cronSecret = normalizeSecret(env.SYNC_JOB_CRON_SECRET, 'SYNC_JOB_CRON_SECRET');

    return {
        baseUrl,
        apiKey,
        syncTimeoutMs,
        maxAttempts,
        leaseMs,
        retryDelaysSeconds: DEFAULT_RETRY_DELAYS_SECONDS,
        cronSecret,
    };
}

module.exports = {
    DEFAULT_SYNC_TIMEOUT_MS,
    DEFAULT_MAX_ATTEMPTS,
    DEFAULT_LEASE_MS,
    DEFAULT_RETRY_DELAYS_SECONDS,
    loadAiConfig,
};
