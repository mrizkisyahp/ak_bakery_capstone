const { isProductionEnv } = require('../utils/env.util');
const DEFAULT_BREVO_API_BASE_URL = 'https://api.brevo.com/v3';
const DEFAULT_MAIL_FROM_ADDRESS = 'no-reply@adiskiranibakery.local';
const DEFAULT_MAIL_FROM_NAME = 'Adis Kirani Bakery';
const DEFAULT_MAIL_TIMEOUT_MS = 10000;
const DEFAULT_FRONTEND_BASE_URL = 'http://localhost:3000';
const DEFAULT_PASSWORD_RESET_PATH = '/reset-kata-sandi';

const ALLOWED_MAIL_PROVIDERS = new Set(['brevo', 'outbox', 'console']);
const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function normalizeHttpUrl(raw, fallback, { name, required = false, requireHttps = false }) {
    const value = raw === undefined || raw === null ? '' : String(raw).trim();
    const chosen = value || fallback;
    if (!chosen) {
        if (required) {
            throw new Error(`${name} wajib diisi.`);
        }
        return '';
    }
    if (chosen.includes('\0')) {
        throw new Error(`${name} tidak boleh mengandung karakter NUL.`);
    }
    let parsed;
    try {
        parsed = new URL(chosen);
    } catch {
        throw new Error(`${name} tidak valid: "${chosen}".`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`${name} wajib menggunakan protokol http atau https.`);
    }
    if (requireHttps && parsed.protocol !== 'https:') {
        throw new Error(`${name} wajib menggunakan protokol https.`);
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error(`${name} tidak boleh mengandung kredensial, query, atau fragment.`);
    }
    return chosen.replace(/\/+$/, '');
}

function normalizeSingleLine(raw, fallback, { name, maxLength = 120, required = false }) {
    const value = raw === undefined || raw === null ? '' : String(raw).trim();
    const chosen = value || fallback;
    if (!chosen) {
        if (required) {
            throw new Error(`${name} wajib diisi.`);
        }
        return '';
    }
    if (/[\u0000\r\n]/.test(chosen)) {
        throw new Error(`${name} mengandung karakter kontrol yang tidak diizinkan.`);
    }
    if (chosen.length > maxLength) {
        throw new Error(`${name} maksimal ${maxLength} karakter.`);
    }
    return chosen;
}

function normalizeEmailAddress(raw, fallback, { name, required = false }) {
    const chosen = normalizeSingleLine(raw, fallback, { name, maxLength: 254, required }).toLowerCase();
    if (!chosen) {
        return '';
    }
    if (!BASIC_EMAIL_REGEX.test(chosen)) {
        throw new Error(`${name} tidak valid.`);
    }
    return chosen;
}

function normalizeResetPath(raw) {
    const chosen = raw === undefined || raw === null || String(raw).trim() === ''
        ? DEFAULT_PASSWORD_RESET_PATH
        : String(raw).trim();

    if (/[\u0000\r\n\s?#]/.test(chosen)) {
        throw new Error('PASSWORD_RESET_PATH mengandung karakter yang tidak diizinkan.');
    }
    if (!chosen.startsWith('/') || chosen.startsWith('//')) {
        throw new Error('PASSWORD_RESET_PATH harus diawali "/" tunggal.');
    }
    if (chosen.includes('..')) {
        throw new Error('PASSWORD_RESET_PATH tidak boleh mengandung "..".');
    }
    return chosen;
}

function loadMailConfig(env = process.env) {
    const isProd = isProductionEnv(env);
    const rawProvider = env.MAIL_PROVIDER === undefined || env.MAIL_PROVIDER === null
        ? ''
        : String(env.MAIL_PROVIDER).trim().toLowerCase();
    const provider = rawProvider || (isProd ? 'brevo' : 'outbox');

    if (!ALLOWED_MAIL_PROVIDERS.has(provider)) {
        throw new Error('MAIL_PROVIDER harus salah satu dari: brevo, outbox, console.');
    }
    if (isProd && provider !== 'brevo') {
        throw new Error('MAIL_PROVIDER wajib "brevo" pada environment production.');
    }

    const brevoApiBaseUrl = normalizeHttpUrl(
        env.BREVO_API_BASE_URL,
        DEFAULT_BREVO_API_BASE_URL,
        {
            name: 'BREVO_API_BASE_URL',
            required: true,
            requireHttps: isProd || provider === 'brevo',
        }
    );

    const rawApiKey = env.BREVO_API_KEY === undefined || env.BREVO_API_KEY === null
        ? ''
        : String(env.BREVO_API_KEY).trim();
    if (/[\u0000\r\n]/.test(rawApiKey)) {
        throw new Error('BREVO_API_KEY mengandung karakter kontrol yang tidak diizinkan.');
    }
    if (provider === 'brevo' && !rawApiKey) {
        throw new Error('BREVO_API_KEY wajib diisi saat MAIL_PROVIDER="brevo".');
    }

    const fromAddress = normalizeEmailAddress(
        env.MAIL_FROM_ADDRESS,
        provider === 'brevo' ? '' : DEFAULT_MAIL_FROM_ADDRESS,
        { name: 'MAIL_FROM_ADDRESS', required: true }
    );
    const fromName = normalizeSingleLine(
        env.MAIL_FROM_NAME,
        DEFAULT_MAIL_FROM_NAME,
        { name: 'MAIL_FROM_NAME', maxLength: 120, required: true }
    );
    const timeoutMs = parseBoundedInt(env.MAIL_TIMEOUT_MS, DEFAULT_MAIL_TIMEOUT_MS, {
        name: 'MAIL_TIMEOUT_MS',
        min: 500,
        max: 30000,
    });

    const frontendBaseUrl = normalizeHttpUrl(
        env.FRONTEND_BASE_URL,
        provider === 'brevo' || isProd ? '' : DEFAULT_FRONTEND_BASE_URL,
        { name: 'FRONTEND_BASE_URL', required: true, requireHttps: isProd }
    );
    const passwordResetPath = normalizeResetPath(env.PASSWORD_RESET_PATH);

    return {
        isProd,
        provider,
        brevoApiBaseUrl,
        brevoApiKey: rawApiKey,
        fromAddress,
        fromName,
        timeoutMs,
        frontendBaseUrl,
        passwordResetPath,
    };
}

module.exports = { loadMailConfig };
