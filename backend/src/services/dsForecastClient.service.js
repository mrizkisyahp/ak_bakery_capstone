const { loadDsConfig } = require('../config/ds.config');
const AppError = require('../utils/appError');
const { isValidDateString, normalizeInstantForSql } = require('../utils/wibDate.util');

const MAX_UPSTREAM_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_PREDICTIONS = 5000;
const MAX_WARNINGS = 20;

function normalizeCleanString(value, maxLen) {
    if (typeof value !== 'string' || /[\u0000\r\n]/.test(value)) {
        return null;
    }
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > maxLen) {
        return null;
    }
    return trimmed;
}

function normalizePredictionItem(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    const productId = normalizeCleanString(item.product_id, 64);
    if (!productId) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    let productName = null;
    if (item.product_name !== undefined && item.product_name !== null) {
        productName = normalizeCleanString(item.product_name, 200);
        if (!productName) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }
    }

    if (typeof item.forecast_date !== 'string' || !isValidDateString(item.forecast_date.trim())) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }
    const forecastDate = item.forecast_date.trim();

    if (typeof item.predicted_quantity !== 'number' || !Number.isFinite(item.predicted_quantity) || item.predicted_quantity < 0) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    let lowerBound = null;
    if (item.lower_bound !== undefined && item.lower_bound !== null) {
        if (typeof item.lower_bound !== 'number' || !Number.isFinite(item.lower_bound) || item.lower_bound < 0) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }
        lowerBound = item.lower_bound;
    }

    let upperBound = null;
    if (item.upper_bound !== undefined && item.upper_bound !== null) {
        if (typeof item.upper_bound !== 'number' || !Number.isFinite(item.upper_bound) || item.upper_bound < 0) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }
        upperBound = item.upper_bound;
    }

    if (lowerBound !== null && upperBound !== null && upperBound < lowerBound) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    return {
        product_id: productId,
        product_name: productName,
        forecast_date: forecastDate,
        predicted_quantity: item.predicted_quantity,
        lower_bound: lowerBound,
        upper_bound: upperBound,
    };
}

async function cancelResponseBodySafe(response) {
    if (response?.body && typeof response.body.cancel === 'function') {
        await response.body.cancel().catch(() => {});
    }
}

function isTimeoutError(err) {
    return (
        Boolean(err) &&
        (err.name === 'TimeoutError' || err.name === 'AbortError' || err.code === 'ABORT_ERR')
    );
}

async function readStreamBoundedText(response) {
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            if (value === undefined || value === null) {
                continue;
            }
            const chunkBuf = Buffer.isBuffer(value)
                ? value
                : typeof value === 'string'
                  ? Buffer.from(value, 'utf8')
                  : Buffer.from(value.buffer, value.byteOffset, value.byteLength);

            totalBytes += chunkBuf.byteLength;
            if (totalBytes > MAX_UPSTREAM_RESPONSE_BYTES) {
                await reader.cancel().catch(() => {});
                throw new AppError('Respons layanan prediksi Data Science melebihi batas ukuran.', 502);
            }
            chunks.push(chunkBuf);
        }
    } catch (err) {
        if (err instanceof AppError) {
            throw err;
        }
        await reader.cancel().catch(() => {});
        if (isTimeoutError(err)) {
            throw new AppError(
                'Layanan prediksi Data Science membutuhkan waktu terlalu lama untuk merespons.',
                504
            );
        }
        throw new AppError('Respons layanan prediksi Data Science gagal dibaca.', 502);
    }

    return Buffer.concat(chunks, totalBytes).toString('utf8');
}

async function readBoundedResponseJson(response) {
    if (!response) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    const rawLength =
        typeof response.headers?.get === 'function' ? response.headers.get('content-length') : null;
    if (rawLength !== null && rawLength !== undefined) {
        const parsedLength = Number(rawLength);
        if (Number.isFinite(parsedLength) && parsedLength > MAX_UPSTREAM_RESPONSE_BYTES) {
            await cancelResponseBodySafe(response);
            throw new AppError('Respons layanan prediksi Data Science melebihi batas ukuran.', 502);
        }
    }

    let text;
    if (response.body && typeof response.body.getReader === 'function') {
        text = await readStreamBoundedText(response);
    } else if (typeof response.text === 'function') {
        try {
            text = await response.text();
        } catch (err) {
            if (isTimeoutError(err)) {
                throw new AppError(
                    'Layanan prediksi Data Science membutuhkan waktu terlalu lama untuk merespons.',
                    504
                );
            }
            throw new AppError('Respons layanan prediksi Data Science gagal dibaca.', 502);
        }

        if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_UPSTREAM_RESPONSE_BYTES) {
            throw new AppError('Respons layanan prediksi Data Science melebihi batas ukuran.', 502);
        }
    } else {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    if (!text.trim()) {
        return null;
    }

    try {
        return JSON.parse(text);
    } catch {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }
}

function createDsForecastClient({ dsConfig = loadDsConfig(), fetchFn = globalThis.fetch } = {}) {
    function assertConfigured() {
        if (!dsConfig.baseUrl || !dsConfig.apiKey || typeof fetchFn !== 'function') {
            throw new AppError('Layanan prediksi Data Science belum dikonfigurasi.', 503);
        }
    }

    async function requestDemandForecast(payload = {}) {
        assertConfigured();

        let response;
        try {
            response = await fetchFn(`${dsConfig.baseUrl}/api/v1/forecasts/demand`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-API-Key': dsConfig.apiKey,
                },
                body: JSON.stringify(payload),
                redirect: 'error',
                signal: AbortSignal.timeout(dsConfig.forecastTimeoutMs),
            });
        } catch (err) {
            if (isTimeoutError(err)) {
                throw new AppError(
                    'Layanan prediksi Data Science membutuhkan waktu terlalu lama untuk merespons.',
                    504
                );
            }
            throw new AppError('Layanan prediksi Data Science tidak dapat dihubungi.', 502);
        }

        if (!response || typeof response !== 'object') {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }

        const statusCode = Number(response.status);
        if (statusCode !== 200) {
            await cancelResponseBodySafe(response);
        }
        if (statusCode === 504) {
            throw new AppError(
                'Layanan prediksi Data Science membutuhkan waktu terlalu lama untuk merespons.',
                504
            );
        }
        if (statusCode === 429 || statusCode === 503) {
            throw new AppError(
                'Layanan prediksi Data Science sedang tidak tersedia atau sibuk. Silakan coba lagi nanti.',
                503
            );
        }
        if (statusCode === 400 || statusCode === 422) {
            throw new AppError('Layanan prediksi Data Science menolak parameter permintaan.', 502);
        }
        if (statusCode !== 200) {
            throw new AppError('Layanan prediksi Data Science sedang mengalami gangguan.', 502);
        }

        const json = await readBoundedResponseJson(response);
        if (!json || typeof json !== 'object' || Array.isArray(json)) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }
        if (json.success === false) {
            throw new AppError('Layanan prediksi Data Science gagal memproses prediksi.', 502);
        }
        if (json.success !== undefined && typeof json.success !== 'boolean') {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }
        if (!Array.isArray(json.predictions) || json.predictions.length > MAX_PREDICTIONS) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }

        const predictions = json.predictions.map(normalizePredictionItem);

        const modelName =
            json.model_name === undefined || json.model_name === null
                ? null
                : normalizeCleanString(json.model_name, 120);
        const modelVersion =
            json.model_version === undefined || json.model_version === null
                ? null
                : normalizeCleanString(json.model_version, 64);

        let generatedAt = null;
        if (json.generated_at !== undefined && json.generated_at !== null) {
            try {
                generatedAt = normalizeInstantForSql(json.generated_at);
            } catch {
                throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
            }
        }

        let warnings = [];
        if (json.warnings !== undefined && json.warnings !== null) {
            if (!Array.isArray(json.warnings) || json.warnings.length > MAX_WARNINGS) {
                throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
            }
            warnings = json.warnings.map((w) => {
                const clean = normalizeCleanString(w, 300);
                if (!clean) {
                    throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
                }
                return clean;
            });
        }

        return {
            model_name: modelName,
            model_version: modelVersion,
            generated_at: generatedAt,
            warnings,
            predictions,
        };
    }

    return {
        requestDemandForecast,
    };
}

module.exports = {
    MAX_UPSTREAM_RESPONSE_BYTES,
    MAX_PREDICTIONS,
    MAX_WARNINGS,
    createDsForecastClient,
};
