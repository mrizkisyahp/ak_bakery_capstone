const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { createOriginCheck } = require('../../src/middlewares/origin.middleware');
const {
    createLoginRateLimiter,
    createChangePasswordRateLimiter,
    createForgotPasswordRateLimiter,
    createResetPasswordRateLimiter,
} = require('../../src/middlewares/rateLimit.middleware');
const {
    changePasswordSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
} = require('../../src/validators/auth.validator');

const BASE_ENV = {
    APP_ENV: 'dev',
    CORS_ORIGIN: 'http://localhost:3000',
    TRUST_PROXY: '0',
    SESSION_COOKIE_NAME: 'ak_session',
    SESSION_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    COOKIE_SAME_SITE: 'lax',
    AUTH_RATE_LIMIT_WINDOW_MS: '900000',
    AUTH_RATE_LIMIT_MAX: '10',
    AUTH_RATE_LIMIT_IP_MAX: '50',
};

function runMiddleware(mw, { method = 'POST', headers = {}, ip = '127.0.0.1', body = {}, auth } = {}) {
    const lowered = Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    );
    const resHeaders = {};
    const req = {
        method,
        ip,
        body,
        auth,
        get: (name) => lowered[name.toLowerCase()],
    };
    const res = {
        set: (name, value) => {
            resHeaders[name.toLowerCase()] = value;
        },
    };

    let nextErr = undefined;
    let nextCalled = false;
    mw(req, res, (err) => {
        nextCalled = true;
        nextErr = err;
    });
    return { req, nextCalled, nextErr, resHeaders };
}

describe('auth.config', () => {
    it('memuat config valid dengan benar', () => {
        const cfg = loadAuthConfig(BASE_ENV);
        assert.deepEqual(cfg.corsOrigins, ['http://localhost:3000']);
        assert.equal(cfg.trustProxy, 0);
        assert.equal(cfg.cookieSecure, false);
        assert.equal(cfg.cookieSameSite, 'lax');
    });

    it('gagal jika APP_ENV=production dan COOKIE_SECURE=false', () => {
        assert.throws(
            () => loadAuthConfig({ ...BASE_ENV, APP_ENV: 'production', COOKIE_SECURE: 'false' }),
            /COOKIE_SECURE wajib "true"/
        );
    });

    it('gagal jika COOKIE_SAME_SITE=none tanpa COOKIE_SECURE=true', () => {
        assert.throws(
            () => loadAuthConfig({ ...BASE_ENV, COOKIE_SAME_SITE: 'none', COOKIE_SECURE: 'false' }),
            /COOKIE_SAME_SITE="none"/
        );
    });

    it('gagal jika TRUST_PROXY diisi boolean "true"', () => {
        assert.throws(
            () => loadAuthConfig({ ...BASE_ENV, TRUST_PROXY: 'true' }),
            /TRUST_PROXY/
        );
    });

    it('gagal jika TRUST_PROXY negatif atau pecahan', () => {
        assert.throws(() => loadAuthConfig({ ...BASE_ENV, TRUST_PROXY: '-1' }), /TRUST_PROXY/);
        assert.throws(() => loadAuthConfig({ ...BASE_ENV, TRUST_PROXY: '1.5' }), /TRUST_PROXY/);
    });

    it('gagal jika SESSION_COOKIE_NAME mengandung karakter tidak valid', () => {
        assert.throws(
            () => loadAuthConfig({ ...BASE_ENV, SESSION_COOKIE_NAME: 'ak session' }),
            /SESSION_COOKIE_NAME/
        );
        assert.throws(
            () => loadAuthConfig({ ...BASE_ENV, SESSION_COOKIE_NAME: 'ak;session' }),
            /SESSION_COOKIE_NAME/
        );
    });
});

describe('origin.middleware', () => {
    const mw = createOriginCheck(['http://localhost:3000']);

    it('mengizinkan method GET/HEAD/OPTIONS tanpa Origin', () => {
        assert.equal(runMiddleware(mw, { method: 'GET', headers: {} }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { method: 'HEAD', headers: {} }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { method: 'OPTIONS', headers: {} }).nextErr, undefined);
    });

    it('mengizinkan POST dengan Origin yang ada di allowlist', () => {
        const { nextCalled, nextErr } = runMiddleware(mw, {
            headers: { Origin: 'http://localhost:3000' },
        });
        assert.equal(nextCalled, true);
        assert.equal(nextErr, undefined);
    });

    it('menolak POST dengan Origin: null meskipun Referer sah', () => {
        const { nextErr } = runMiddleware(mw, {
            headers: { Origin: 'null', Referer: 'http://localhost:3000/login' },
        });
        assert.equal(nextErr.statusCode, 403);
    });

    it('menolak POST dengan Origin kosong atau trailing slash', () => {
        assert.equal(runMiddleware(mw, { headers: { Origin: '' } }).nextErr.statusCode, 403);
        assert.equal(
            runMiddleware(mw, { headers: { Origin: 'http://localhost:3000/' } }).nextErr.statusCode,
            403
        );
    });

    it('mengizinkan Referer sah saat Origin tidak ada dan menolak Referer salah / kosong', () => {
        const ok = runMiddleware(mw, {
            headers: { Referer: 'http://localhost:3000/login?next=/dashboard' },
        });
        assert.equal(ok.nextErr, undefined);

        const badRef = runMiddleware(mw, {
            headers: { Referer: 'https://evil.example/phish' },
        });
        assert.equal(badRef.nextErr.statusCode, 403);

        const missing = runMiddleware(mw, { headers: {} });
        assert.equal(missing.nextErr.statusCode, 403);
    });
});

describe('rateLimit.middleware', () => {
    it('memblokir bucket per-IP+identifier dengan 429 dan Retry-After', () => {
        let clock = 1_000_000;
        const blocked = [];
        const mw = createLoginRateLimiter({
            windowMs: 60_000,
            maxPerKey: 2,
            maxPerIp: 10,
            now: () => clock,
            onBlocked: (info) => blocked.push(info),
        });

        assert.equal(runMiddleware(mw, { body: { identifier: 'Owner' } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { body: { identifier: '  owner  ' } }).nextErr, undefined);

        const third = runMiddleware(mw, { body: { identifier: 'OWNER' } });
        assert.equal(third.nextErr.statusCode, 429);
        assert.equal(third.resHeaders['retry-after'], '60');
        assert.equal(blocked.length, 1);
        assert.equal(blocked[0].ip, undefined);
        assert.equal(Object.prototype.hasOwnProperty.call(blocked[0], 'ip'), false);

        clock += 60_001;
        assert.equal(runMiddleware(mw, { body: { identifier: 'owner' } }).nextErr, undefined);
    });

    it('clearAccountBucket mereset bucket akun tetapi tetap mempertahankan hitungan per-IP', () => {
        const mw = createLoginRateLimiter({
            windowMs: 60_000,
            maxPerKey: 2,
            maxPerIp: 3,
            now: () => 1_000_000,
            onBlocked: () => { },
        });

        const first = runMiddleware(mw, { body: { identifier: 'spg1' } });
        assert.equal(first.nextErr, undefined);
        assert.equal(runMiddleware(mw, { body: { identifier: 'spg1' } }).nextErr, undefined);

        mw.clearAccountBucket(first.req);

        // Percobaan ke-3 lolos bucket akun karena sudah di-reset, lalu kena limit per-IP di percobaan ke-4
        assert.equal(runMiddleware(mw, { body: { identifier: 'spg1' } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { body: { identifier: 'spg1' } }).nextErr.statusCode, 429);
    });

    it('memblokir bucket per-IP meskipun identifier diganti-ganti', () => {
        const mw = createLoginRateLimiter({
            windowMs: 60_000,
            maxPerKey: 10,
            maxPerIp: 3,
            now: () => 1_000_000,
            onBlocked: () => { },
        });

        assert.equal(runMiddleware(mw, { body: { identifier: 'a' } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { body: { identifier: 'b' } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { body: { identifier: 'c' } }).nextErr, undefined);

        const fourth = runMiddleware(mw, { body: { identifier: 'd' } });
        assert.equal(fourth.nextErr.statusCode, 429);
        assert.equal(fourth.resHeaders['retry-after'], '60');
    });
});

describe('changePassword.rateLimit.middleware', () => {
    it('memblokir bucket userId yang sama meskipun IP berganti-ganti dengan 429 dan Retry-After', () => {
        let clock = 1_000_000;
        const blocked = [];
        const mw = createChangePasswordRateLimiter({
            windowMs: 60_000,
            maxPerKey: 2,
            maxPerIp: 10,
            now: () => clock,
            onBlocked: (info) => blocked.push(info),
        });

        const auth = { user: { id: 'user-1' } };
        assert.equal(runMiddleware(mw, { ip: '10.0.0.1', auth }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { ip: '10.0.0.2', auth }).nextErr, undefined);

        const third = runMiddleware(mw, { ip: '10.0.0.3', auth });
        assert.equal(third.nextErr.statusCode, 429);
        assert.equal(third.resHeaders['retry-after'], '60');
        assert.equal(blocked.length, 1);
        assert.equal(blocked[0].bucket, 'user');
        assert.equal(blocked[0].ip, undefined);
        assert.equal(Object.prototype.hasOwnProperty.call(blocked[0], 'ip'), false);

        clock += 60_001;
        assert.equal(runMiddleware(mw, { ip: '10.0.0.4', auth }).nextErr, undefined);
    });

    it('clearAccountBucket mereset bucket user tetapi tetap mempertahankan hitungan per-IP', () => {
        const mw = createChangePasswordRateLimiter({
            windowMs: 60_000,
            maxPerKey: 2,
            maxPerIp: 3,
            now: () => 1_000_000,
            onBlocked: () => { },
        });

        const auth = { user: { id: 'user-1' } };
        const first = runMiddleware(mw, { ip: '127.0.0.1', auth });
        assert.equal(first.nextErr, undefined);
        assert.equal(runMiddleware(mw, { ip: '127.0.0.1', auth }).nextErr, undefined);

        mw.clearAccountBucket(first.req);

        assert.equal(runMiddleware(mw, { ip: '127.0.0.1', auth }).nextErr, undefined);
        const fourth = runMiddleware(mw, { ip: '127.0.0.1', auth });
        assert.equal(fourth.nextErr.statusCode, 429);
        assert.equal(fourth.resHeaders['retry-after'], '60');
    });

    it('memblokir bucket per-IP meskipun userId berganti-ganti', () => {
        const mw = createChangePasswordRateLimiter({
            windowMs: 60_000,
            maxPerKey: 10,
            maxPerIp: 3,
            now: () => 1_000_000,
            onBlocked: () => { },
        });

        assert.equal(runMiddleware(mw, { ip: '127.0.0.1', auth: { user: { id: 'u1' } } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { ip: '127.0.0.1', auth: { user: { id: 'u2' } } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { ip: '127.0.0.1', auth: { user: { id: 'u3' } } }).nextErr, undefined);

        const fourth = runMiddleware(mw, { ip: '127.0.0.1', auth: { user: { id: 'u4' } } });
        assert.equal(fourth.nextErr.statusCode, 429);
        assert.equal(fourth.resHeaders['retry-after'], '60');
    });
});

describe('changePasswordSchema', () => {
    it('menerima password valid dan mempertahankan spasi di awal/akhir tanpa trim', () => {
        const payload = {
            current_password: '  oldPass1  ',
            new_password: '  SecretPass123!  ',
        };
        const { error, value } = changePasswordSchema.validate(payload, {
            abortEarly: false,
            stripUnknown: false,
        });
        assert.equal(error, undefined);
        assert.equal(value.current_password, '  oldPass1  ');
        assert.equal(value.new_password, '  SecretPass123!  ');
    });

    it('menolak password < 8 karakter, > 128 karakter, hanya spasi, NUL byte, sama, field asing, dan body kosong', () => {
        const cases = [
            undefined,
            {},
            { current_password: 'oldPass1', new_password: 'short' },
            { current_password: 'oldPass1', new_password: 'a'.repeat(129) },
            { current_password: 'a'.repeat(129), new_password: 'ValidNewPassword1!' },
            { current_password: 'oldPass1', new_password: '        ' },
            { current_password: 'oldPass1', new_password: 'valid\u0000pass' },
            { current_password: 'old\u0000pass', new_password: 'ValidNewPassword1!' },
            { current_password: 'oldPass1', new_password: 'ValidNewPassword1!', role: 'SUPERADMIN' },
        ];

        for (const payload of cases) {
            const { error } = changePasswordSchema.validate(payload, {
                abortEarly: false,
                stripUnknown: false,
            });
            assert.ok(error, `Payload harus ditolak: ${JSON.stringify(payload)}`);
        }

        const secretSame = 'SameSecretPass99!';
        const { error: sameErr } = changePasswordSchema.validate(
            { current_password: secretSame, new_password: secretSame },
            { abortEarly: false, stripUnknown: false }
        );
        assert.ok(sameErr);
        const joinedMsg = sameErr.details.map((d) => d.message).join(', ');
        assert.equal(joinedMsg.includes(secretSame), false);
        assert.match(joinedMsg, /berbeda/);

        const surrogateCurrent = 'Password1\uD800';
        const surrogateNew = 'Password1\uD801';
        const { error: surrogateErr } = changePasswordSchema.validate(
            { current_password: surrogateCurrent, new_password: surrogateNew },
            { abortEarly: false, stripUnknown: false }
        );
        assert.ok(surrogateErr);
        const surrogateMsg = surrogateErr.details.map((d) => d.message).join(', ');
        assert.equal(surrogateMsg.includes(surrogateCurrent), false);
        assert.equal(surrogateMsg.includes(surrogateNew), false);
        assert.match(surrogateMsg, /Password baru harus berbeda dari password saat ini\./);
    });
});

describe('auth.config password reset bounds', () => {
    it('menggunakan default password reset saat env kosong dan memvalidasi batas angka', () => {
        const cfg = loadAuthConfig(BASE_ENV);
        assert.equal(cfg.passwordResetTtlMinutes, 30);
        assert.equal(cfg.passwordResetTtlMs, 30 * 60 * 1000);
        assert.equal(cfg.passwordResetRateLimitWindowMs, 900000);
        assert.equal(cfg.passwordResetRateLimitMax, 5);
        assert.equal(cfg.passwordResetRateLimitIpMax, 20);

        const custom = loadAuthConfig({
            ...BASE_ENV,
            PASSWORD_RESET_TTL_MINUTES: '15',
            PASSWORD_RESET_RATE_LIMIT_WINDOW_MS: '60000',
            PASSWORD_RESET_RATE_LIMIT_MAX: '3',
            PASSWORD_RESET_RATE_LIMIT_IP_MAX: '10',
        });
        assert.equal(custom.passwordResetTtlMinutes, 15);
        assert.equal(custom.passwordResetRateLimitWindowMs, 60000);
        assert.equal(custom.passwordResetRateLimitMax, 3);
        assert.equal(custom.passwordResetRateLimitIpMax, 10);

        assert.throws(
            () => loadAuthConfig({ ...BASE_ENV, PASSWORD_RESET_TTL_MINUTES: '0' }),
            /PASSWORD_RESET_TTL_MINUTES/
        );
        assert.throws(
            () => loadAuthConfig({ ...BASE_ENV, PASSWORD_RESET_RATE_LIMIT_MAX: 'abc' }),
            /PASSWORD_RESET_RATE_LIMIT_MAX/
        );
    });
});

describe('forgotPasswordSchema & resetPasswordSchema', () => {
    it('memvalidasi dan menormalisasi email pada forgotPasswordSchema', () => {
        const { error, value } = forgotPasswordSchema.validate(
            { email: '  Owner@Example.COM  ' },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(error, undefined);
        assert.equal(value.email, 'owner@example.com');

        for (const bad of [{}, { email: 'bukan-email' }, { email: 'a@b.com', extra: 1 }]) {
            const res = forgotPasswordSchema.validate(bad, { abortEarly: false, stripUnknown: false });
            assert.ok(res.error);
        }
    });

    it('memvalidasi resetPasswordSchema tanpa trim password dan menolak payload invalid', () => {
        const { error, value } = resetPasswordSchema.validate(
            { token: 'a'.repeat(64), new_password: '  ValidReset123!  ' },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(error, undefined);
        assert.equal(value.new_password, '  ValidReset123!  ');

        for (const bad of [
            {},
            { token: '', new_password: 'ValidReset123!' },
            { token: 'a'.repeat(64), new_password: 'short' },
            { token: 'a'.repeat(64), new_password: '        ' },
            { token: 'a'.repeat(64), new_password: 'ValidReset123!', role: 'SUPERADMIN' },
        ]) {
            const res = resetPasswordSchema.validate(bad, { abortEarly: false, stripUnknown: false });
            assert.ok(res.error);
        }
    });
});

describe('forgot & reset password rate limiters', () => {
    it('createForgotPasswordRateLimiter membatasi per email lintas IP tanpa log PII', () => {
        const blockedLogs = [];
        const mw = createForgotPasswordRateLimiter({
            windowMs: 60_000,
            maxPerKey: 2,
            maxPerIp: 10,
            now: () => 1_000_000,
            onBlocked: (info) => blockedLogs.push(info),
        });

        assert.equal(
            runMiddleware(mw, { ip: '10.0.0.1', body: { email: 'Owner@Example.com' } }).nextErr,
            undefined
        );
        assert.equal(
            runMiddleware(mw, { ip: '10.0.0.2', body: { email: '  owner@example.com ' } }).nextErr,
            undefined
        );

        const third = runMiddleware(mw, { ip: '10.0.0.3', body: { email: 'owner@example.com' } });
        assert.equal(third.nextErr.statusCode, 429);
        assert.equal(third.resHeaders['retry-after'], '60');
        assert.equal(blockedLogs[0].bucket, 'forgot_email');
        assert.equal(JSON.stringify(blockedLogs).includes('owner@example.com'), false);
    });

    it('createResetPasswordRateLimiter membatasi per hash token lintas IP dan per IP', () => {
        const blockedLogs = [];
        const mw = createResetPasswordRateLimiter({
            windowMs: 60_000,
            maxPerKey: 2,
            maxPerIp: 3,
            now: () => 1_000_000,
            onBlocked: (info) => blockedLogs.push(info),
        });

        const rawToken = 'b'.repeat(64);
        assert.equal(runMiddleware(mw, { ip: '10.0.0.1', body: { token: rawToken } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { ip: '10.0.0.2', body: { token: rawToken } }).nextErr, undefined);
        const third = runMiddleware(mw, { ip: '10.0.0.3', body: { token: rawToken } });
        assert.equal(third.nextErr.statusCode, 429);
        assert.equal(JSON.stringify(blockedLogs).includes(rawToken), false);

        assert.equal(runMiddleware(mw, { ip: '10.0.0.9', body: { token: 't1' } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { ip: '10.0.0.9', body: { token: 't2' } }).nextErr, undefined);
        assert.equal(runMiddleware(mw, { ip: '10.0.0.9', body: { token: 't3' } }).nextErr, undefined);
        const fourthIp = runMiddleware(mw, { ip: '10.0.0.9', body: { token: 't4' } });
        assert.equal(fourthIp.nextErr.statusCode, 429);
    });
});

