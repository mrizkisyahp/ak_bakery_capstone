const { loadDsConfig } = require('../config/ds.config');
const AppError = require('../utils/appError');

const MAX_UPSTREAM_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_FORECAST_RECORDS = 100;
const PREDICTION_MODES = Object.freeze([
    'ml_adaptive_ridge_fs02',
    'historical_median_fallback',
    'not_supported_unknown_sku',
]);
const PREDICTION_MODE_SET = new Set(PREDICTION_MODES);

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

function isNonNegativeFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function normalizeWeeklyPredictionItem(item, expectedProductCode) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    const productId = normalizeCleanString(item.product_id, 64);
    if (!productId || productId !== expectedProductCode) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    if (typeof item.eligible !== 'boolean') {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    const mode = typeof item.prediction_mode === 'string' ? item.prediction_mode.trim() : '';
    if (!PREDICTION_MODE_SET.has(mode)) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    const note = normalizeCleanString(item.note, 500);
    if (!note) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    const qty = item.predicted_weekly_qty_w4;
    const lower = item.lower_bound_p10;
    const upper = item.upper_bound_p90;

    if (mode === 'not_supported_unknown_sku') {
        if (item.eligible !== false || qty !== null || lower !== null || upper !== null) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }
        return {
            product_id: productId,
            eligible: false,
            prediction_mode: mode,
            predicted_weekly_qty_w4: null,
            lower_bound_p10: null,
            upper_bound_p90: null,
            note,
        };
    }

    if (mode === 'ml_adaptive_ridge_fs02' && item.eligible !== true) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }
    if (mode === 'historical_median_fallback' && item.eligible !== false) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    if (
        !isNonNegativeFiniteNumber(qty) ||
        !isNonNegativeFiniteNumber(lower) ||
        !isNonNegativeFiniteNumber(upper) ||
        upper < lower
    ) {
        throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
    }

    return {
        product_id: productId,
        eligible: item.eligible,
        prediction_mode: mode,
        predicted_weekly_qty_w4: qty,
        lower_bound_p10: lower,
        upper_bound_p90: upper,
        note,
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

    async function requestWeeklyForecast({ records } = {}) {
        assertConfigured();

        if (!Array.isArray(records) || records.length < 1 || records.length > MAX_FORECAST_RECORDS) {
            throw new AppError(`Daftar records forecast wajib berisi 1-${MAX_FORECAST_RECORDS} item.`, 400);
        }

        let response;
        try {
            response = await fetchFn(`${dsConfig.baseUrl}/api/v1/forecast`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-API-Key': dsConfig.apiKey,
                },
                body: JSON.stringify({ records }),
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
        if (json.success !== true) {
            throw new AppError('Layanan prediksi Data Science gagal memproses prediksi.', 502);
        }

        const modelName = normalizeCleanString(json.model_name, 120);
        const modelVersion = normalizeCleanString(json.model_version, 64);
        if (!modelName || !modelVersion) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }

        if (!Array.isArray(json.predictions) || json.predictions.length !== records.length) {
            throw new AppError('Respons layanan prediksi Data Science tidak valid.', 502);
        }

        const predictions = json.predictions.map((item, idx) =>
            normalizeWeeklyPredictionItem(item, records[idx].product_id)
        );

        return {
            model_name: modelName,
            model_version: modelVersion,
            predictions,
        };
    }

    function getCacheIdentity() {
        return {
            base_url: dsConfig.baseUrl || null,
        };
    }

    return {
        assertConfigured,
        getCacheIdentity,
        requestWeeklyForecast,
    };
}

module.exports = {
    MAX_UPSTREAM_RESPONSE_BYTES,
    MAX_FORECAST_RECORDS,
    PREDICTION_MODES,
    createDsForecastClient,
};
