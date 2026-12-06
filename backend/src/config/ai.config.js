const DEFAULT_SYNC_TIMEOUT_MS = 12000;
const DEFAULT_CHAT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_LEASE_MS = 30000;
const DEFAULT_RETRY_DELAYS_SECONDS = Object.freeze([5, 15, 45, 120]);
const DEFAULT_CHAT_COOKIE_NAME = 'ak_chat_session';
const DEFAULT_CHAT_SESSION_TTL_DAYS = 30;
const DEFAULT_CHAT_RETENTION_DAYS = 30;
const DEFAULT_CHAT_RATE_LIMIT_WINDOW_MS = 60000;
const DEFAULT_CHAT_RATE_LIMIT_MAX = 10;
const DEFAULT_CHAT_RATE_LIMIT_IP_MAX = 20;
const DEFAULT_CHAT_READ_RATE_LIMIT_MAX = 60;
const DEFAULT_CHAT_READ_RATE_LIMIT_IP_MAX = 120;
const DEFAULT_CHAT_STALE_PENDING_BUFFER_MS = 10000;
const CHAT_COOKIE_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const DAY_MS = 24 * 60 * 60 * 1000;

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

function normalizeCookieName(raw, fallback, name) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return fallback;
    }
    const trimmed = String(raw).trim();
    if (!CHAT_COOKIE_NAME_REGEX.test(trimmed)) {
        throw new Error(`${name} mengandung karakter yang tidak valid untuk cookie.`);
    }
    return trimmed;
}

function loadAiConfig(env = process.env) {
    const baseUrl = normalizeAiBaseUrl(env.AI_SERVICE_BASE_URL);
    const apiKey = normalizeSecret(env.AI_SERVICE_API_KEY, 'AI_SERVICE_API_KEY');
    const syncTimeoutMs = parseBoundedInt(
        env.AI_SERVICE_SYNC_TIMEOUT_MS,
        DEFAULT_SYNC_TIMEOUT_MS,
        { name: 'AI_SERVICE_SYNC_TIMEOUT_MS', min: 500, max: 60000 }
    );
    const chatTimeoutMs = parseBoundedInt(
        env.AI_SERVICE_CHAT_TIMEOUT_MS,
        DEFAULT_CHAT_TIMEOUT_MS,
        { name: 'AI_SERVICE_CHAT_TIMEOUT_MS', min: 500, max: 60000 }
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

    const chatCookieName = normalizeCookieName(
        env.CHAT_COOKIE_NAME,
        DEFAULT_CHAT_COOKIE_NAME,
        'CHAT_COOKIE_NAME'
    );
    const chatSessionTtlDays = parseBoundedInt(
        env.CHAT_SESSION_TTL_DAYS,
        DEFAULT_CHAT_SESSION_TTL_DAYS,
        { name: 'CHAT_SESSION_TTL_DAYS', min: 1, max: 365 }
    );
    const chatRetentionDays = parseBoundedInt(
        env.CHAT_RETENTION_DAYS,
        DEFAULT_CHAT_RETENTION_DAYS,
        { name: 'CHAT_RETENTION_DAYS', min: 1, max: 365 }
    );
    const chatRateLimitWindowMs = parseBoundedInt(
        env.CHAT_RATE_LIMIT_WINDOW_MS,
        DEFAULT_CHAT_RATE_LIMIT_WINDOW_MS,
        { name: 'CHAT_RATE_LIMIT_WINDOW_MS', min: 1000, max: 3600000 }
    );
    const chatRateLimitMax = parseBoundedInt(
        env.CHAT_RATE_LIMIT_MAX,
        DEFAULT_CHAT_RATE_LIMIT_MAX,
        { name: 'CHAT_RATE_LIMIT_MAX', min: 1, max: 1000 }
    );
    const chatRateLimitIpMax = parseBoundedInt(
        env.CHAT_RATE_LIMIT_IP_MAX,
        DEFAULT_CHAT_RATE_LIMIT_IP_MAX,
        { name: 'CHAT_RATE_LIMIT_IP_MAX', min: 1, max: 2000 }
    );
    const chatReadRateLimitMax = parseBoundedInt(
        env.CHAT_READ_RATE_LIMIT_MAX,
        DEFAULT_CHAT_READ_RATE_LIMIT_MAX,
        { name: 'CHAT_READ_RATE_LIMIT_MAX', min: 1, max: 2000 }
    );
    const chatReadRateLimitIpMax = parseBoundedInt(
        env.CHAT_READ_RATE_LIMIT_IP_MAX,
        DEFAULT_CHAT_READ_RATE_LIMIT_IP_MAX,
        { name: 'CHAT_READ_RATE_LIMIT_IP_MAX', min: 1, max: 5000 }
    );
    const defaultStalePendingMs = Math.max(chatTimeoutMs + DEFAULT_CHAT_STALE_PENDING_BUFFER_MS, 30000);
    const chatStalePendingMs = parseBoundedInt(
        env.CHAT_STALE_PENDING_MS,
        defaultStalePendingMs,
        { name: 'CHAT_STALE_PENDING_MS', min: 1000, max: 600000 }
    );
    if (chatStalePendingMs <= chatTimeoutMs) {
        throw new Error('CHAT_STALE_PENDING_MS harus lebih besar dari AI_SERVICE_CHAT_TIMEOUT_MS.');
    }

    return {
        baseUrl,
        apiKey,
        syncTimeoutMs,
        chatTimeoutMs,
        maxAttempts,
        leaseMs,
        retryDelaysSeconds: DEFAULT_RETRY_DELAYS_SECONDS,
        cronSecret,
        chatCookieName,
        chatSessionTtlDays,
        chatSessionTtlMs: chatSessionTtlDays * DAY_MS,
        chatRetentionDays,
        chatRateLimitWindowMs,
        chatRateLimitMax,
        chatRateLimitIpMax,
        chatReadRateLimitMax,
        chatReadRateLimitIpMax,
        chatStalePendingMs,
    };
}

module.exports = {
    DEFAULT_SYNC_TIMEOUT_MS,
    DEFAULT_CHAT_TIMEOUT_MS,
    DEFAULT_MAX_ATTEMPTS,
    DEFAULT_LEASE_MS,
    DEFAULT_RETRY_DELAYS_SECONDS,
    DEFAULT_CHAT_COOKIE_NAME,
    DEFAULT_CHAT_SESSION_TTL_DAYS,
    DEFAULT_CHAT_RETENTION_DAYS,
    DEFAULT_CHAT_RATE_LIMIT_WINDOW_MS,
    DEFAULT_CHAT_RATE_LIMIT_MAX,
    DEFAULT_CHAT_RATE_LIMIT_IP_MAX,
    DEFAULT_CHAT_READ_RATE_LIMIT_MAX,
    DEFAULT_CHAT_READ_RATE_LIMIT_IP_MAX,
    DEFAULT_CHAT_STALE_PENDING_BUFFER_MS,
    loadAiConfig,
};
