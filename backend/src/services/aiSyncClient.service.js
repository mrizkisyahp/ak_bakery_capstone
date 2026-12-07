const { loadAiConfig } = require('../config/ai.config');
const { normalizeUuid } = require('../utils/query.util');
const { isTimeoutError, readBoundedResponseBody } = require('../utils/httpClient.util');

const MAX_LAST_ERROR_LENGTH = 500;
const MAX_AI_SYNC_RESPONSE_BYTES = 512 * 1024;

function sanitizeSyncError(rawMessage, secretValues = []) {
    let text = rawMessage === undefined || rawMessage === null ? '' : String(rawMessage);

    for (const secret of secretValues) {
        if (typeof secret === 'string' && secret.length > 0) {
            text = text.split(secret).join('[REDACTED]');
        }
    }

    text = text
        .replace(
            /("?(?:x-api-key|x-cron-secret|authorization|api[-_]?key|secret)"?\s*[:=]\s*"?)(?:bearer\s+)?[^"\s,;}\]]+("?)/gi,
            '$1[REDACTED]$2'
        )
        .replace(/bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
        .replace(/[\u0000-\u001F\u007F]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!text) {
        return 'UNKNOWN_ERROR';
    }
    if (text.length > MAX_LAST_ERROR_LENGTH) {
        return `${text.slice(0, MAX_LAST_ERROR_LENGTH - 3)}...`;
    }
    return text;
}

function isRetryableHttpStatus(statusCode) {
    return statusCode === 408 || statusCode === 429 || statusCode >= 500;
}

function extractUpstreamDetail({ json, text }) {
    if (json && typeof json === 'object') {
        if (typeof json.detail === 'string' && json.detail.trim()) {
            return json.detail;
        }
        if (typeof json.message === 'string' && json.message.trim()) {
            return json.message;
        }
    }
    return text;
}

function createAiSyncClient({ aiConfig = loadAiConfig(), fetchFn = globalThis.fetch } = {}) {
    const secrets = [aiConfig.apiKey, aiConfig.cronSecret].filter(Boolean);

    function assertConfigured() {
        if (!aiConfig.baseUrl || !aiConfig.apiKey) {
            return {
                ok: false,
                retryable: false,
                code: 'AI_SERVICE_UNCONFIGURED',
                statusCode: null,
                message: 'AI_SERVICE_UNCONFIGURED: Konfigurasi AI_SERVICE_BASE_URL dan AI_SERVICE_API_KEY belum lengkap.',
            };
        }
        if (typeof fetchFn !== 'function') {
            return {
                ok: false,
                retryable: false,
                code: 'FETCH_UNAVAILABLE',
                statusCode: null,
                message: 'FETCH_UNAVAILABLE: HTTP client fetch tidak tersedia pada runtime.',
            };
        }
        return null;
    }

    async function sendRequest({ method, path, body, expectedFaqId }) {
        const configError = assertConfigured();
        if (configError) {
            return configError;
        }

        const headers = {
            'X-API-Key': aiConfig.apiKey,
        };
        const fetchOptions = {
            method,
            headers,
            redirect: 'error',
            signal: AbortSignal.timeout(aiConfig.syncTimeoutMs),
        };
        if (body !== undefined) {
            headers['Content-Type'] = 'application/json';
            fetchOptions.body = JSON.stringify(body);
        }

        let response;
        try {
            response = await fetchFn(`${aiConfig.baseUrl}${path}`, fetchOptions);
        } catch (err) {
            if (isTimeoutError(err)) {
                return {
                    ok: false,
                    retryable: true,
                    code: 'TIMEOUT',
                    statusCode: null,
                    message: sanitizeSyncError(
                        `TIMEOUT: Permintaan ke AI service melebihi ${aiConfig.syncTimeoutMs}ms.`,
                        secrets
                    ),
                };
            }
            return {
                ok: false,
                retryable: true,
                code: 'NETWORK_ERROR',
                statusCode: null,
                message: sanitizeSyncError(
                    `NETWORK_ERROR: ${err && err.message ? err.message : 'Koneksi ke AI service gagal.'}`,
                    secrets
                ),
            };
        }

        const statusCode = Number(response.status);
        let text = '';
        let json = null;
        try {
            ({ text, json } = await readBoundedResponseBody(response, {
                maxBytes: MAX_AI_SYNC_RESPONSE_BYTES,
            }));
        } catch (err) {
            if (isTimeoutError(err)) {
                return {
                    ok: false,
                    retryable: true,
                    code: 'TIMEOUT',
                    statusCode: null,
                    message: sanitizeSyncError(
                        `TIMEOUT: Permintaan ke AI service melebihi ${aiConfig.syncTimeoutMs}ms.`,
                        secrets
                    ),
                };
            }
            return {
                ok: false,
                retryable: true,
                code: 'UPSTREAM_INVALID_RESPONSE',
                statusCode: Number.isFinite(statusCode) ? statusCode : null,
                message: sanitizeSyncError(
                    'UPSTREAM_INVALID_RESPONSE: Respons body dari AI service gagal dibaca atau melebihi batas ukuran.',
                    secrets
                ),
            };
        }

        if (statusCode === 200) {
            const matchesFaqId =
                Boolean(json) &&
                typeof json.faq_id === 'string' &&
                normalizeUuid(json.faq_id) === normalizeUuid(String(expectedFaqId));
            if (!json || json.success !== true || !matchesFaqId) {
                return {
                    ok: false,
                    retryable: true,
                    code: 'UPSTREAM_INVALID_RESPONSE',
                    statusCode: 200,
                    message: sanitizeSyncError(
                        'UPSTREAM_INVALID_RESPONSE: Respons 200 dari AI service tidak valid atau faq_id tidak cocok.',
                        secrets
                    ),
                };
            }
            return {
                ok: true,
                statusCode: 200,
                body: json,
            };
        }

        const detail = extractUpstreamDetail({ json, text });
        return {
            ok: false,
            retryable: isRetryableHttpStatus(statusCode),
            code: `HTTP_${statusCode}`,
            statusCode,
            message: sanitizeSyncError(
                detail ? `HTTP_${statusCode}: ${detail}` : `HTTP_${statusCode}: AI service mengembalikan status ${statusCode}.`,
                secrets
            ),
        };
    }

    async function upsertFaq({ faqId, question, answer, version, isActive = true }) {
        const normalizedFaqId = normalizeUuid(faqId);
        return sendRequest({
            method: 'POST',
            path: '/api/v1/faq/sync',
            expectedFaqId: normalizedFaqId,
            body: {
                faq_id: normalizedFaqId,
                question,
                answer,
                is_active: Boolean(isActive),
                version: Number(version),
            },
        });
    }

    async function deleteFaq({ faqId }) {
        const normalizedFaqId = normalizeUuid(faqId);
        return sendRequest({
            method: 'DELETE',
            path: `/api/v1/faq/${encodeURIComponent(normalizedFaqId)}`,
            expectedFaqId: normalizedFaqId,
        });
    }

    return {
        upsertFaq,
        deleteFaq,
    };
}

module.exports = {
    createAiSyncClient,
    sanitizeSyncError,
};
