const { isProductionEnv } = require('../utils/env.util');
const COOKIE_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function parseNonNegativeInt(raw, name) {
    if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
        throw new Error(`${name} harus berupa bilangan bulat >= 0 (bukan boolean).`);
    }
    return Number.parseInt(raw.trim(), 10);
}

function parsePositiveInt(raw, name) {
    const value = parseNonNegativeInt(raw, name);
    if (value <= 0) {
        throw new Error(`${name} harus lebih besar dari 0.`);
    }
    return value;
}

function parseOptionalBoundedInt(raw, fallback, { name, min, max }) {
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

function parseStrictBoolean(raw, name) {
    const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    throw new Error(`${name} harus bernilai "true" atau "false".`);
}

function parseAllowedOrigins(raw) {
    if (typeof raw !== 'string' || !raw.trim()) {
        throw new Error('CORS_ORIGIN wajib diisi.');
    }

    const origins = raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

    if (origins.length === 0) {
        throw new Error('CORS_ORIGIN tidak boleh kosong.');
    }

    for (const origin of origins) {
        let parsed;
        try {
            parsed = new URL(origin);
        } catch {
            throw new Error(`CORS_ORIGIN tidak valid: "${origin}".`);
        }
        if (parsed.origin !== origin) {
            throw new Error(`CORS_ORIGIN harus berupa origin murni tanpa path: "${origin}".`);
        }
    }

    return origins;
}

function loadAuthConfig(env = process.env) {
    const isProd = isProductionEnv(env);
    const corsOrigins = parseAllowedOrigins(env.CORS_ORIGIN);
    const trustProxy = parseNonNegativeInt(env.TRUST_PROXY, 'TRUST_PROXY');

    const sessionCookieName = (env.SESSION_COOKIE_NAME || '').trim();
    if (!sessionCookieName) {
        throw new Error('SESSION_COOKIE_NAME wajib diisi.');
    }
    if (!COOKIE_NAME_REGEX.test(sessionCookieName)) {
        throw new Error('SESSION_COOKIE_NAME mengandung karakter yang tidak valid untuk cookie.');
    }

    const sessionTtlDays = parsePositiveInt(env.SESSION_TTL_DAYS, 'SESSION_TTL_DAYS');
    const cookieSecure = parseStrictBoolean(env.COOKIE_SECURE, 'COOKIE_SECURE');

    const cookieSameSite = (env.COOKIE_SAME_SITE || '').trim().toLowerCase();
    if (!['lax', 'strict', 'none'].includes(cookieSameSite)) {
        throw new Error('COOKIE_SAME_SITE harus salah satu dari: lax, strict, none.');
    }

    if (isProd && !cookieSecure) {
        throw new Error('COOKIE_SECURE wajib "true" pada environment production.');
    }

    if (cookieSameSite === 'none' && !cookieSecure) {
        throw new Error('COOKIE_SAME_SITE="none" wajib disertai COOKIE_SECURE="true".');
    }

    if (sessionCookieName.startsWith('__Host-') && !cookieSecure) {
        throw new Error('Cookie dengan prefix __Host- wajib disertai COOKIE_SECURE="true".');
    }

    const rateLimitWindowMs = parsePositiveInt(
        env.AUTH_RATE_LIMIT_WINDOW_MS,
        'AUTH_RATE_LIMIT_WINDOW_MS'
    );
    const rateLimitMax = parsePositiveInt(env.AUTH_RATE_LIMIT_MAX, 'AUTH_RATE_LIMIT_MAX');
    const rateLimitIpMax = parsePositiveInt(env.AUTH_RATE_LIMIT_IP_MAX, 'AUTH_RATE_LIMIT_IP_MAX');
    const passwordResetTtlMinutes = parseOptionalBoundedInt(
        env.PASSWORD_RESET_TTL_MINUTES,
        30,
        { name: 'PASSWORD_RESET_TTL_MINUTES', min: 1, max: 1440 }
    );
    const passwordResetRateLimitWindowMs = parseOptionalBoundedInt(
        env.PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
        rateLimitWindowMs,
        { name: 'PASSWORD_RESET_RATE_LIMIT_WINDOW_MS', min: 1000, max: 86400000 }
    );
    const passwordResetRateLimitMax = parseOptionalBoundedInt(
        env.PASSWORD_RESET_RATE_LIMIT_MAX,
        5,
        { name: 'PASSWORD_RESET_RATE_LIMIT_MAX', min: 1, max: 1000 }
    );
    const passwordResetRateLimitIpMax = parseOptionalBoundedInt(
        env.PASSWORD_RESET_RATE_LIMIT_IP_MAX,
        20,
        { name: 'PASSWORD_RESET_RATE_LIMIT_IP_MAX', min: 1, max: 10000 }
    );
    const rawProxySharedSecret =
        typeof env.PROXY_SHARED_SECRET === 'string' ? env.PROXY_SHARED_SECRET.trim() : '';
    if (rawProxySharedSecret && /[\s\u0000-\u001F\u007F]/.test(rawProxySharedSecret)) {
        throw new Error('PROXY_SHARED_SECRET tidak boleh mengandung spasi atau karakter kontrol.');
    }

    return {
        isProd,
        corsOrigins,
        trustProxy,
        proxySharedSecret: rawProxySharedSecret,
        sessionCookieName,
        sessionTtlDays,
        sessionTtlMs: sessionTtlDays * 24 * 60 * 60 * 1000,
        cookieSecure,
        cookieSameSite,
        rateLimitWindowMs,
        rateLimitMax,
        rateLimitIpMax,
        passwordResetTtlMinutes,
        passwordResetTtlMs: passwordResetTtlMinutes * 60 * 1000,
        passwordResetRateLimitWindowMs,
        passwordResetRateLimitMax,
        passwordResetRateLimitIpMax,
    };
}

module.exports = { loadAuthConfig };