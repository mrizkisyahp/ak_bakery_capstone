const { randomUUID } = require('node:crypto');
const { loadMailConfig } = require('../config/mail.config');
const AppError = require('../utils/appError');
const { isTimeoutError, readBoundedResponseBody } = require('../utils/httpClient.util');

const MAX_MAIL_RESPONSE_BYTES = 256 * 1024;

const HTML_ESCAPE_MAP = Object.freeze({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
});

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

function sanitizeSingleLine(value) {
    return String(value ?? '').replace(/[\r\n\u0000]/g, '').trim();
}

function buildResetPasswordUrl({ frontendBaseUrl, resetPasswordPath, rawToken }) {
    const base = String(frontendBaseUrl || '').replace(/\/+$/, '');
    const path = String(resetPasswordPath || '/reset-kata-sandi');
    const url = new URL(`${base}${path}`);
    url.searchParams.set('token', String(rawToken || ''));
    return url.toString();
}

function createMailProvider({
    mailConfig = loadMailConfig(),
    fetchFn = global.fetch,
    logger = console,
    maxOutboxEntries = 100,
} = {}) {
    const outbox = [];

    async function sendPasswordResetEmail({
        toEmail,
        toName = '',
        rawToken,
        expiresAt,
        ttlMinutes = 30,
    } = {}) {
        const safeEmail = sanitizeSingleLine(toEmail).toLowerCase();
        const safeName = sanitizeSingleLine(toName);
        if (!safeEmail) {
            throw new AppError('Alamat email tujuan wajib tersedia.', 400);
        }
        if (typeof rawToken !== 'string' || !rawToken) {
            throw new AppError('Token reset password wajib tersedia.', 400);
        }

        const safeTtlMinutes = Number.isInteger(ttlMinutes) && ttlMinutes > 0 ? ttlMinutes : 30;
        const expiresIso =
            expiresAt instanceof Date
                ? expiresAt.toISOString()
                : expiresAt
                    ? String(expiresAt)
                    : '';

        const resetUrl = buildResetPasswordUrl({
            frontendBaseUrl: mailConfig.frontendBaseUrl,
            resetPasswordPath: mailConfig.passwordResetPath,
            rawToken,
        });

        const subject = 'Reset Password Akun Adis Kirani Bakery';
        const displayName = safeName || 'Pengguna';
        const textContent = [
            `Halo ${displayName},`,
            '',
            'Kami menerima permintaan reset password untuk akun Adis Kirani Bakery Anda.',
            `Buka tautan berikut dalam ${safeTtlMinutes} menit untuk menetapkan password baru:`,
            resetUrl,
            '',
            'Jika Anda tidak meminta reset password, abaikan email ini.',
        ].join('\n');

        const htmlContent = [
            `<p>Halo ${escapeHtml(displayName)},</p>`,
            '<p>Kami menerima permintaan reset password untuk akun Adis Kirani Bakery Anda.</p>',
            `<p>Tautan ini berlaku selama <strong>${safeTtlMinutes} menit</strong>:</p>`,
            `<p><a href="${escapeHtml(resetUrl)}">Reset Password</a></p>`,
            '<p>Jika Anda tidak meminta reset password, abaikan email ini.</p>',
        ].join('');

        if (mailConfig.provider === 'outbox') {
            while (outbox.length >= maxOutboxEntries) {
                outbox.shift();
            }
            const id = randomUUID();
            outbox.push({
                id,
                toEmail: safeEmail,
                toName: safeName,
                subject,
                resetUrl,
                expiresAt: expiresIso,
                ttlMinutes: safeTtlMinutes,
                textContent,
                htmlContent,
                sentAt: new Date().toISOString(),
            });
            return { provider: 'outbox', messageId: id };
        }

        if (mailConfig.provider === 'console') {
            const id = randomUUID();
            if (logger && typeof logger.info === 'function') {
                logger.info(
                    `[MAIL_CONSOLE] Email reset password diproses (ttlMinutes=${safeTtlMinutes}, expiresAt=${expiresIso})`
                );
            }
            return { provider: 'console', messageId: id };
        }

        if (typeof fetchFn !== 'function') {
            throw new AppError('Layanan pengiriman email sedang mengalami gangguan.', 502);
        }

        const recipient = safeName ? { email: safeEmail, name: safeName } : { email: safeEmail };
        const payload = {
            sender: {
                name: sanitizeSingleLine(mailConfig.fromName) || 'Adis Kirani Bakery',
                email: sanitizeSingleLine(mailConfig.fromAddress),
            },
            to: [recipient],
            subject,
            htmlContent,
            textContent,
        };

        let response;
        try {
            response = await fetchFn(`${mailConfig.brevoApiBaseUrl}/smtp/email`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'api-key': mailConfig.brevoApiKey,
                },
                body: JSON.stringify(payload),
                redirect: 'error',
                signal: AbortSignal.timeout(mailConfig.timeoutMs),
            });
        } catch (error) {
            if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
                throw new AppError('Waktu koneksi ke layanan pengiriman email habis.', 504);
            }
            throw new AppError('Layanan pengiriman email sedang tidak dapat dijangkau.', 502);
        }

        if (!response || typeof response.ok !== 'boolean') {
            throw new AppError('Layanan pengiriman email sedang mengalami gangguan.', 502);
        }

        let body = null;
        try {
            ({ json: body } = await readBoundedResponseBody(response, {
                maxBytes: MAX_MAIL_RESPONSE_BYTES,
            }));
        } catch (error) {
            if (isTimeoutError(error)) {
                throw new AppError('Waktu koneksi ke layanan pengiriman email habis.', 504);
            }
            throw new AppError('Layanan pengiriman email sedang mengalami gangguan.', 502);
        }

        if (!response.ok) {
            throw new AppError('Layanan pengiriman email sedang mengalami gangguan.', 502);
        }

        const messageId =
            (body && typeof body.messageId === 'string' && body.messageId) ||
            (body && Array.isArray(body.messageIds) && typeof body.messageIds[0] === 'string'
                ? body.messageIds[0]
                : null);

        return {
            provider: 'brevo',
            messageId,
        };
    }

    return {
        sendPasswordResetEmail,
        getOutbox: () => outbox.slice(),
        clearOutbox: () => {
            outbox.length = 0;
        },
    };
}

module.exports = {
    createMailProvider,
    buildResetPasswordUrl,
    escapeHtml,
    sanitizeSingleLine,
};
