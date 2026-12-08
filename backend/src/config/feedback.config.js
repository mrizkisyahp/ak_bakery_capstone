const DEFAULT_FEEDBACK_RATE_LIMIT_WINDOW_MS = 900000;
const DEFAULT_FEEDBACK_RATE_LIMIT_MAX = 5;
const DEFAULT_FEEDBACK_RATE_LIMIT_IP_MAX = 15;
const DEFAULT_FEEDBACK_READ_RATE_LIMIT_WINDOW_MS = 60000;
const DEFAULT_FEEDBACK_READ_RATE_LIMIT_MAX = 60;
const DEFAULT_FEEDBACK_READ_RATE_LIMIT_IP_MAX = 120;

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

function loadFeedbackConfig(env = process.env) {
    const submitRateLimitWindowMs = parseBoundedInt(
        env.FEEDBACK_RATE_LIMIT_WINDOW_MS,
        DEFAULT_FEEDBACK_RATE_LIMIT_WINDOW_MS,
        { name: 'FEEDBACK_RATE_LIMIT_WINDOW_MS', min: 1000, max: 86400000 }
    );
    const submitRateLimitMax = parseBoundedInt(
        env.FEEDBACK_RATE_LIMIT_MAX,
        DEFAULT_FEEDBACK_RATE_LIMIT_MAX,
        { name: 'FEEDBACK_RATE_LIMIT_MAX', min: 1, max: 1000 }
    );
    const submitRateLimitIpMax = parseBoundedInt(
        env.FEEDBACK_RATE_LIMIT_IP_MAX,
        DEFAULT_FEEDBACK_RATE_LIMIT_IP_MAX,
        { name: 'FEEDBACK_RATE_LIMIT_IP_MAX', min: 1, max: 10000 }
    );
    const readRateLimitWindowMs = parseBoundedInt(
        env.FEEDBACK_READ_RATE_LIMIT_WINDOW_MS,
        DEFAULT_FEEDBACK_READ_RATE_LIMIT_WINDOW_MS,
        { name: 'FEEDBACK_READ_RATE_LIMIT_WINDOW_MS', min: 1000, max: 3600000 }
    );
    const readRateLimitMax = parseBoundedInt(
        env.FEEDBACK_READ_RATE_LIMIT_MAX,
        DEFAULT_FEEDBACK_READ_RATE_LIMIT_MAX,
        { name: 'FEEDBACK_READ_RATE_LIMIT_MAX', min: 1, max: 2000 }
    );
    const readRateLimitIpMax = parseBoundedInt(
        env.FEEDBACK_READ_RATE_LIMIT_IP_MAX,
        DEFAULT_FEEDBACK_READ_RATE_LIMIT_IP_MAX,
        { name: 'FEEDBACK_READ_RATE_LIMIT_IP_MAX', min: 1, max: 5000 }
    );

    return {
        submitRateLimitWindowMs,
        submitRateLimitMax,
        submitRateLimitIpMax,
        readRateLimitWindowMs,
        readRateLimitMax,
        readRateLimitIpMax,
    };
}

module.exports = {
    loadFeedbackConfig,
};
