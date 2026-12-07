const { loadAiConfig } = require('../config/ai.config');
const { isTimeoutError, readBoundedResponseBody } = require('../utils/httpClient.util');

const MAX_OPTIONAL_METADATA_LEN = 120;
const MAX_AI_CHAT_RESPONSE_BYTES = 1024 * 1024;

function normalizeOptionalMetadata(value) {
    if (typeof value !== 'string' || value.includes('\u0000')) {
        return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }
    return trimmed.slice(0, MAX_OPTIONAL_METADATA_LEN);
}

function mapHttpErrorStatus(statusCode) {
    if (statusCode === 401 || statusCode === 403) {
        return {
            errorCode: 'AI_AUTH_ERROR',
            publicStatus: 502,
            publicMessage: 'Layanan chatbot mengalami kendala autentikasi. Silakan coba lagi nanti.',
        };
    }
    if (statusCode === 400 || statusCode === 422) {
        return {
            errorCode: 'AI_VALIDATION_ERROR',
            publicStatus: 502,
            publicMessage: 'Layanan chatbot menolak permintaan yang dikirim. Silakan coba lagi.',
        };
    }
    if (statusCode === 429) {
        return {
            errorCode: 'AI_RATE_LIMITED',
            publicStatus: 503,
            publicMessage: 'Layanan chatbot sedang sibuk. Silakan coba beberapa saat lagi.',
        };
    }
    if (statusCode === 504) {
        return {
            errorCode: 'AI_TIMEOUT',
            publicStatus: 504,
            publicMessage: 'Layanan chatbot membutuhkan waktu terlalu lama untuk merespons. Silakan coba lagi.',
        };
    }
    if (statusCode === 503) {
        return {
            errorCode: 'AI_SERVICE_UNAVAILABLE',
            publicStatus: 503,
            publicMessage: 'Layanan chatbot sedang tidak tersedia. Silakan coba lagi nanti.',
        };
    }
    if (statusCode === 502) {
        return {
            errorCode: 'AI_BAD_GATEWAY',
            publicStatus: 502,
            publicMessage: 'Layanan chatbot sedang mengalami gangguan upstream. Silakan coba lagi nanti.',
        };
    }
    if (statusCode >= 500) {
        return {
            errorCode: 'AI_UPSTREAM_ERROR',
            publicStatus: 502,
            publicMessage: 'Layanan chatbot sedang mengalami gangguan. Silakan coba lagi nanti.',
        };
    }
    return {
        errorCode: `AI_HTTP_${statusCode}`,
        publicStatus: 502,
        publicMessage: 'Layanan chatbot gagal memproses permintaan. Silakan coba lagi nanti.',
    };
}

function createAiChatClient({ aiConfig = loadAiConfig(), fetchFn = globalThis.fetch } = {}) {
    function assertConfigured() {
        if (!aiConfig.baseUrl || !aiConfig.apiKey) {
            return {
                ok: false,
                errorCode: 'AI_SERVICE_UNCONFIGURED',
                statusCode: null,
                publicStatus: 503,
                publicMessage: 'Layanan chatbot sedang tidak tersedia. Silakan coba lagi nanti.',
            };
        }
        if (typeof fetchFn !== 'function') {
            return {
                ok: false,
                errorCode: 'FETCH_UNAVAILABLE',
                statusCode: null,
                publicStatus: 503,
                publicMessage: 'Layanan chatbot sedang tidak tersedia. Silakan coba lagi nanti.',
            };
        }
        return null;
    }

    async function sendMessage({ message }) {
        const configError = assertConfigured();
        if (configError) {
            return configError;
        }

        let response;
        try {
            response = await fetchFn(`${aiConfig.baseUrl}/api/v1/chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-API-Key': aiConfig.apiKey,
                },
                body: JSON.stringify({ message }),
                redirect: 'error',
                signal: AbortSignal.timeout(aiConfig.chatTimeoutMs),
            });
        } catch (err) {
            if (isTimeoutError(err)) {
                return {
                    ok: false,
                    errorCode: 'AI_TIMEOUT',
                    statusCode: null,
                    publicStatus: 504,
                    publicMessage:
                        'Layanan chatbot membutuhkan waktu terlalu lama untuk merespons. Silakan coba lagi.',
                };
            }
            return {
                ok: false,
                errorCode: 'AI_NETWORK_ERROR',
                statusCode: null,
                publicStatus: 502,
                publicMessage: 'Layanan chatbot sedang tidak dapat dihubungi. Silakan coba lagi nanti.',
            };
        }

        if (!response || typeof response !== 'object') {
            return {
                ok: false,
                errorCode: 'AI_INVALID_RESPONSE',
                statusCode: null,
                publicStatus: 502,
                publicMessage: 'Respons layanan chatbot tidak valid. Silakan coba lagi.',
            };
        }

        let json = null;
        const statusCode = Number(response.status);
        try {
            ({ json } = await readBoundedResponseBody(response, {
                maxBytes: MAX_AI_CHAT_RESPONSE_BYTES,
            }));
        } catch (err) {
            if (isTimeoutError(err)) {
                return {
                    ok: false,
                    errorCode: 'AI_TIMEOUT',
                    statusCode: null,
                    publicStatus: 504,
                    publicMessage:
                        'Layanan chatbot membutuhkan waktu terlalu lama untuk merespons. Silakan coba lagi.',
                };
            }
            return {
                ok: false,
                errorCode: 'AI_INVALID_RESPONSE',
                statusCode: Number.isFinite(statusCode) ? statusCode : null,
                publicStatus: 502,
                publicMessage: 'Respons layanan chatbot tidak valid. Silakan coba lagi.',
            };
        }

        if (statusCode === 200) {
            if (!json || typeof json !== 'object' || Array.isArray(json)) {
                return {
                    ok: false,
                    errorCode: 'AI_INVALID_RESPONSE',
                    statusCode: 200,
                    publicStatus: 502,
                    publicMessage: 'Respons layanan chatbot tidak valid. Silakan coba lagi.',
                };
            }

            if (json.success === false) {
                return {
                    ok: false,
                    errorCode: 'AI_UPSTREAM_REJECTED',
                    statusCode: 200,
                    publicStatus: 502,
                    publicMessage: 'Layanan chatbot gagal memproses pesan. Silakan coba lagi.',
                };
            }

            if (json.success !== undefined && typeof json.success !== 'boolean') {
                return {
                    ok: false,
                    errorCode: 'AI_INVALID_RESPONSE',
                    statusCode: 200,
                    publicStatus: 502,
                    publicMessage: 'Respons layanan chatbot tidak valid. Silakan coba lagi.',
                };
            }

            const rawAnswer = json.answer;
            const answer =
                typeof rawAnswer === 'string' && !rawAnswer.includes('\u0000')
                    ? rawAnswer.trim()
                    : '';

            if (!answer) {
                return {
                    ok: false,
                    errorCode: 'AI_INVALID_RESPONSE',
                    statusCode: 200,
                    publicStatus: 502,
                    publicMessage: 'Respons layanan chatbot tidak valid. Silakan coba lagi.',
                };
            }

            return {
                ok: true,
                statusCode: 200,
                answer,
                intent: normalizeOptionalMetadata(json.intent),
                modelName: normalizeOptionalMetadata(json.model_name),
            };
        }

        const mapped = mapHttpErrorStatus(statusCode);
        return {
            ok: false,
            errorCode: mapped.errorCode,
            statusCode,
            publicStatus: mapped.publicStatus,
            publicMessage: mapped.publicMessage,
        };
    }

    return {
        sendMessage,
    };
}

module.exports = {
    createAiChatClient,
};
