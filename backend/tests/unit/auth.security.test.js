const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { createOriginCheck } = require('../../src/middlewares/origin.middleware');
const { createLoginRateLimiter } = require('../../src/middlewares/rateLimit.middleware');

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

function runMiddleware(mw, { method = 'POST', headers = {}, ip = '127.0.0.1', body = {} } = {}) {
    const lowered = Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    );
    const resHeaders = {};
    const req = {
        method,
        ip,
        body,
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

