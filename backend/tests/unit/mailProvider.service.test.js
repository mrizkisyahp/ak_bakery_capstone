const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadMailConfig } = require('../../src/config/mail.config');
const {
    createMailProvider,
    buildResetPasswordUrl,
    escapeHtml,
    sanitizeSingleLine,
} = require('../../src/services/mailProvider.service');

const BASE_DEV_ENV = {
    APP_ENV: 'dev',
    NODE_ENV: 'development',
};

const BASE_PROD_ENV = {
    APP_ENV: 'production',
    NODE_ENV: 'production',
    MAIL_PROVIDER: 'brevo',
    BREVO_API_KEY: 'xkeysib-secret-test-value',
    BREVO_API_BASE_URL: 'https://api.brevo.com/v3',
    MAIL_FROM_ADDRESS: 'no-reply@adiskirani.com',
    MAIL_FROM_NAME: 'Adis Kirani Bakery',
    MAIL_TIMEOUT_MS: '8000',
    FRONTEND_BASE_URL: 'https://adiskirani.com',
    PASSWORD_RESET_PATH: '/reset-password',
};

describe('mail.config', () => {
    it('menggunakan default outbox yang aman saat dev', () => {
        const cfg = loadMailConfig(BASE_DEV_ENV);
        assert.equal(cfg.provider, 'outbox');
        assert.equal(cfg.brevoApiBaseUrl, 'https://api.brevo.com/v3');
        assert.equal(cfg.fromAddress, 'no-reply@adiskiranibakery.local');
        assert.equal(cfg.fromName, 'Adis Kirani Bakery');
        assert.equal(cfg.timeoutMs, 10000);
        assert.equal(cfg.frontendBaseUrl, 'http://localhost:3000');
        assert.equal(cfg.passwordResetPath, '/reset-kata-sandi');
    });

    it('memaksa provider brevo dan menolak outbox/console saat production', () => {
        const cfg = loadMailConfig(BASE_PROD_ENV);
        assert.equal(cfg.provider, 'brevo');
        assert.equal(cfg.isProd, true);

        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, MAIL_PROVIDER: 'outbox' }),
            /MAIL_PROVIDER wajib "brevo"/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, MAIL_PROVIDER: 'console' }),
            /MAIL_PROVIDER wajib "brevo"/
        );
    });

    it('menolak konfigurasi brevo yang tidak lengkap atau URL/path tidak valid', () => {
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, BREVO_API_KEY: '' }),
            /BREVO_API_KEY/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, MAIL_FROM_ADDRESS: '' }),
            /MAIL_FROM_ADDRESS/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, MAIL_FROM_ADDRESS: 'bukan-email' }),
            /MAIL_FROM_ADDRESS/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, FRONTEND_BASE_URL: '' }),
            /FRONTEND_BASE_URL/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, BREVO_API_BASE_URL: 'ftp://api.brevo.com' }),
            /BREVO_API_BASE_URL/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, BREVO_API_BASE_URL: 'http://api.brevo.com/v3' }),
            /https/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_DEV_ENV, MAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'key', BREVO_API_BASE_URL: 'http://api.brevo.com/v3' }),
            /https/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, FRONTEND_BASE_URL: 'http://adiskirani.com' }),
            /https/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, BREVO_API_KEY: "bad\r\nkey" }),
            /BREVO_API_KEY/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, FRONTEND_BASE_URL: 'https://user:pass@adiskirani.com' }),
            /FRONTEND_BASE_URL/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, PASSWORD_RESET_PATH: '//evil.com' }),
            /PASSWORD_RESET_PATH/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, PASSWORD_RESET_PATH: '/reset/../admin' }),
            /PASSWORD_RESET_PATH/
        );
        assert.throws(
            () => loadMailConfig({ ...BASE_PROD_ENV, MAIL_TIMEOUT_MS: '100' }),
            /MAIL_TIMEOUT_MS/
        );
    });
});

describe('mailProvider.service', () => {
    it('escapeHtml, sanitizeSingleLine, dan buildResetPasswordUrl bekerja aman', () => {
        assert.equal(escapeHtml('<script>"a\'&</script>'), '&lt;script&gt;&quot;a&#39;&amp;&lt;/script&gt;');
        assert.equal(sanitizeSingleLine("  Budi\r\nSantoso\u0000 "), 'BudiSantoso');
        assert.equal(
            buildResetPasswordUrl({
                frontendBaseUrl: 'https://adiskirani.com/',
                resetPasswordPath: '/reset-password',
                rawToken: 'abc123',
            }),
            'https://adiskirani.com/reset-password?token=abc123'
        );
        assert.equal(
            buildResetPasswordUrl({
                frontendBaseUrl: 'https://adiskirani.com/',
                rawToken: 'abc123',
            }),
            'https://adiskirani.com/reset-kata-sandi?token=abc123'
        );
    });

    it('mode outbox menyimpan email terbatas FIFO, escape HTML, dan tidak membocorkan API key', async () => {
        const provider = createMailProvider({
            mailConfig: loadMailConfig(BASE_DEV_ENV),
            maxOutboxEntries: 2,
        });

        await provider.sendPasswordResetEmail({
            toEmail: 'USER1@Example.com',
            toName: '<b>Budi</b>',
            rawToken: 'a'.repeat(64),
            expiresAt: new Date('2026-12-06T12:30:00Z'),
            ttlMinutes: 30,
        });
        await provider.sendPasswordResetEmail({
            toEmail: 'user2@example.com',
            toName: 'Siti',
            rawToken: 'b'.repeat(64),
            expiresAt: new Date('2026-12-06T12:35:00Z'),
            ttlMinutes: 30,
        });
        await provider.sendPasswordResetEmail({
            toEmail: 'user3@example.com',
            toName: 'Ani',
            rawToken: 'c'.repeat(64),
            expiresAt: new Date('2026-12-06T12:40:00Z'),
            ttlMinutes: 30,
        });

        const items = provider.getOutbox();
        assert.equal(items.length, 2);
        assert.equal(items[0].toEmail, 'user2@example.com');
        assert.equal(items[1].toEmail, 'user3@example.com');

        provider.clearOutbox();
        assert.equal(provider.getOutbox().length, 0);

        await provider.sendPasswordResetEmail({
            toEmail: 'xss@example.com',
            toName: '<img src=x onerror=alert(1)>',
            rawToken: 'd'.repeat(64),
            expiresAt: new Date('2026-12-06T12:45:00Z'),
            ttlMinutes: 30,
        });
        const [xssMail] = provider.getOutbox();
        assert.equal(xssMail.htmlContent.includes('<img'), false);
        assert.match(xssMail.htmlContent, /&lt;img src=x onerror=alert\(1\)&gt;/);
        assert.match(xssMail.resetUrl, /\?token=dddd/);
    });

    it('mode console mencatat log tanpa PII email atau token mentah', async () => {
        const logs = [];
        const provider = createMailProvider({
            mailConfig: loadMailConfig({ ...BASE_DEV_ENV, MAIL_PROVIDER: 'console' }),
            logger: { info: (msg) => logs.push(msg) },
        });
        const rawToken = 'f'.repeat(64);
        const result = await provider.sendPasswordResetEmail({
            toEmail: 'rahasia.owner@example.com',
            toName: 'Owner Rahasia',
            rawToken,
            expiresAt: new Date('2026-12-06T12:30:00Z'),
            ttlMinutes: 30,
        });

        assert.equal(result.provider, 'console');
        assert.equal(logs.length, 1);
        assert.equal(logs[0].includes('rahasia.owner@example.com'), false);
        assert.equal(logs[0].includes('Owner Rahasia'), false);
        assert.equal(logs[0].includes(rawToken), false);
    });

    it('mode brevo mengirim payload HTTP API yang tepat dan menyembunyikan rahasia saat error', async () => {
        const calls = [];
        const rawToken = '9'.repeat(64);
        const mailConfig = loadMailConfig(BASE_PROD_ENV);

        const okProvider = createMailProvider({
            mailConfig,
            fetchFn: async (url, init) => {
                calls.push({ url, init });
                return {
                    ok: true,
                    status: 201,
                    json: async () => ({ messageId: '<msg-123@brevo>' }),
                };
            },
        });

        const okRes = await okProvider.sendPasswordResetEmail({
            toEmail: 'Kasir@Example.com',
            toName: 'Kasir Satu',
            rawToken,
            expiresAt: new Date('2026-12-06T12:30:00Z'),
            ttlMinutes: 30,
        });

        assert.equal(okRes.provider, 'brevo');
        assert.equal(okRes.messageId, '<msg-123@brevo>');
        assert.equal(calls.length, 1);
        assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
        assert.equal(calls[0].init.method, 'POST');
        assert.equal(calls[0].init.redirect, 'error');
        assert.equal(calls[0].init.headers['api-key'], 'xkeysib-secret-test-value');

        const parsedBody = JSON.parse(calls[0].init.body);
        assert.equal(parsedBody.sender.email, 'no-reply@adiskirani.com');
        assert.deepEqual(parsedBody.to, [{ email: 'kasir@example.com', name: 'Kasir Satu' }]);
        assert.match(parsedBody.textContent, new RegExp(`token=${rawToken}`));

        const errorProviders = [
            createMailProvider({
                mailConfig,
                fetchFn: async () => ({
                    ok: false,
                    status: 401,
                    json: async () => ({ message: 'bad xkeysib-secret-test-value' }),
                }),
            }),
            createMailProvider({
                mailConfig,
                fetchFn: async () => undefined,
            }),
            createMailProvider({
                mailConfig,
                fetchFn: async () => {
                    throw new Error('connect ECONNREFUSED xkeysib-secret-test-value kasir@example.com');
                },
            }),
            createMailProvider({
                mailConfig,
                fetchFn: async () => {
                    const err = new Error('aborted');
                    err.name = 'TimeoutError';
                    throw err;
                },
            }),
        ];

        for (let i = 0; i < errorProviders.length; i += 1) {
            await assert.rejects(
                () =>
                    errorProviders[i].sendPasswordResetEmail({
                        toEmail: 'kasir@example.com',
                        toName: 'Kasir Satu',
                        rawToken,
                        expiresAt: new Date('2026-12-06T12:30:00Z'),
                        ttlMinutes: 30,
                    }),
                (err) => {
                    assert.equal(err.isOperational, true);
                    assert.equal(err.message.includes('xkeysib-secret-test-value'), false);
                    assert.equal(err.message.includes('kasir@example.com'), false);
                    assert.equal(err.message.includes(rawToken), false);
                    if (i === 3) {
                        assert.equal(err.statusCode, 504);
                    } else {
                        assert.equal(err.statusCode, 502);
                    }
                    return true;
                }
            );
        }
    });

    it('AUD-H01: memetakan TimeoutError dan payload > 256 KiB saat baca body ke 504 dan 502', async () => {
        const mailConfig = loadMailConfig(BASE_PROD_ENV);
        const rawToken = '9'.repeat(64);

        const bodyTimeoutMail = createMailProvider({
            mailConfig,
            fetchFn: async () => ({
                ok: true,
                status: 201,
                json: async () => {
                    const err = new Error('body stall');
                    err.name = 'TimeoutError';
                    throw err;
                },
            }),
        });
        await assert.rejects(
            () =>
                bodyTimeoutMail.sendPasswordResetEmail({
                    toEmail: 'kasir@example.com',
                    toName: 'Kasir Satu',
                    rawToken,
                    expiresAt: new Date('2026-12-06T12:30:00Z'),
                    ttlMinutes: 30,
                }),
            (err) => err.statusCode === 504
        );

        const oversizedMail = createMailProvider({
            mailConfig,
            fetchFn: async () => new Response('x'.repeat(256 * 1024 + 32), { status: 201 }),
        });
        await assert.rejects(
            () =>
                oversizedMail.sendPasswordResetEmail({
                    toEmail: 'kasir@example.com',
                    toName: 'Kasir Satu',
                    rawToken,
                    expiresAt: new Date('2026-12-06T12:30:00Z'),
                    ttlMinutes: 30,
                }),
            (err) => err.statusCode === 502
        );
    });
});
