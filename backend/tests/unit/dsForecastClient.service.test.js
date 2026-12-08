const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    MAX_UPSTREAM_RESPONSE_BYTES,
    MAX_FORECAST_RECORDS,
    createDsForecastClient,
} = require('../../src/services/dsForecastClient.service');
const { loadDsConfig } = require('../../src/config/ds.config');

describe('DS Forecast Client Unit Tests', () => {
    const baseConfig = loadDsConfig({
        DS_SERVICE_BASE_URL: 'https://ds-service.internal.example',
        DS_SERVICE_API_KEY: 'super-secret-ds-key',
        DS_SERVICE_FORECAST_TIMEOUT_MS: '5000',
    });

    const sampleRecords = [
        { product_id: 'P015', lag_2: 11, lag_3: 7, rolling_mean_4: 12.5 },
        { product_id: 'P001', lag_2: null, lag_3: null, rolling_mean_4: null },
        { product_id: 'P999', lag_2: null, lag_3: null, rolling_mean_4: null },
    ];

    it('fails closed with 503 when DS service is unconfigured', async () => {
        const client = createDsForecastClient({
            dsConfig: loadDsConfig({}),
            fetchFn: async () => {
                throw new Error('should not be called');
            },
        });

        assert.throws(() => client.assertConfigured(), (err) => err.statusCode === 503);
        await assert.rejects(
            () => client.requestWeeklyForecast({ records: sampleRecords }),
            (err) => err.statusCode === 503
        );
    });

    it('validates local batch bounds (1..100 records)', async () => {
        const client = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => {
                throw new Error('should not be called');
            },
        });

        await assert.rejects(
            () => client.requestWeeklyForecast({ records: [] }),
            (err) => err.statusCode === 400
        );
        const tooMany = Array.from({ length: MAX_FORECAST_RECORDS + 1 }, (_, i) => ({
            product_id: `P${i}`,
            lag_2: null,
            lag_3: null,
            rolling_mean_4: null,
        }));
        await assert.rejects(
            () => client.requestWeeklyForecast({ records: tooMany }),
            (err) => err.statusCode === 400
        );
    });

    it('calls POST /api/v1/forecast with redirect=error + X-API-Key and returns normalized whitelisted v1.4 predictions', async () => {
        let capturedUrl;
        let capturedInit;
        const client = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async (url, init) => {
                capturedUrl = url;
                capturedInit = init;
                return {
                    status: 200,
                    headers: { get: () => null },
                    text: async () =>
                        JSON.stringify({
                            success: true,
                            model_name: 'Adaptive50+Ridge(a=50.0) log1p',
                            model_version: '1.1.0',
                            predictions: [
                                {
                                    product_id: 'P015',
                                    eligible: true,
                                    prediction_mode: 'ml_adaptive_ridge_fs02',
                                    predicted_weekly_qty_w4: 12.91,
                                    lower_bound_p10: 5.4,
                                    upper_bound_p90: 19.35,
                                    note: 'Estimasi penjualan tercatat pekan W4.',
                                    internal_debug: 'should-strip',
                                },
                                {
                                    product_id: 'P001',
                                    eligible: false,
                                    prediction_mode: 'historical_median_fallback',
                                    predicted_weekly_qty_w4: 7.0,
                                    lower_bound_p10: 2.68,
                                    upper_bound_p90: 10.71,
                                    note: 'SKU di luar cakupan ML (19 pekan histori).',
                                },
                                {
                                    product_id: 'P999',
                                    eligible: false,
                                    prediction_mode: 'not_supported_unknown_sku',
                                    predicted_weekly_qty_w4: null,
                                    lower_bound_p10: null,
                                    upper_bound_p90: null,
                                    note: 'Produk belum memiliki histori Transmart yang memadai.',
                                },
                            ],
                            extra_internal_field: 'secret',
                        }),
                };
            },
        });

        const result = await client.requestWeeklyForecast({ records: sampleRecords });
        assert.equal(capturedUrl, 'https://ds-service.internal.example/api/v1/forecast');
        assert.equal(capturedInit.method, 'POST');
        assert.equal(capturedInit.redirect, 'error');
        assert.equal(capturedInit.headers['X-API-Key'], 'super-secret-ds-key');
        assert.deepEqual(JSON.parse(capturedInit.body), { records: sampleRecords });
        assert.equal(result.model_name, 'Adaptive50+Ridge(a=50.0) log1p');
        assert.equal(result.model_version, '1.1.0');
        assert.equal(result.predictions.length, 3);
        assert.equal('internal_debug' in result.predictions[0], false);
        assert.equal('extra_internal_field' in result, false);
        assert.equal(result.predictions[2].predicted_weekly_qty_w4, null);
    });

    it('maps TimeoutError to 504 and network errors to sanitized 502', async () => {
        const timeoutClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => {
                const err = new Error('timed out against https://ds-service.internal.example');
                err.name = 'TimeoutError';
                throw err;
            },
        });

        await assert.rejects(
            () => timeoutClient.requestWeeklyForecast({ records: sampleRecords }),
            (err) => err.statusCode === 504 && !err.message.includes('ds-service.internal.example')
        );

        const netClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => {
                throw new Error('ECONNREFUSED super-secret-ds-key');
            },
        });

        await assert.rejects(
            () => netClient.requestWeeklyForecast({ records: sampleRecords }),
            (err) => err.statusCode === 502 && !err.message.includes('super-secret-ds-key')
        );
    });

    it('maps upstream HTTP statuses, oversized responses, order/SKU mismatch, and malformed modes safely', async () => {
        for (const [status, expectedStatus] of [
            [429, 503],
            [503, 503],
            [504, 504],
            [400, 502],
            [422, 502],
            [500, 502],
        ]) {
            const c = createDsForecastClient({
                dsConfig: baseConfig,
                fetchFn: async () => ({
                    status,
                    headers: { get: () => null },
                    text: async () => 'raw-upstream-stack-trace',
                }),
            });
            await assert.rejects(
                () => c.requestWeeklyForecast({ records: sampleRecords.slice(0, 1) }),
                (err) => err.statusCode === expectedStatus && !err.message.includes('stack-trace')
            );
        }

        const badResponses = [
            // Mismatched SKU order
            {
                success: true,
                model_name: 'M',
                model_version: '1.0',
                predictions: [
                    {
                        product_id: 'P001',
                        eligible: true,
                        prediction_mode: 'ml_adaptive_ridge_fs02',
                        predicted_weekly_qty_w4: 10,
                        lower_bound_p10: 5,
                        upper_bound_p90: 15,
                        note: 'ok',
                    },
                ],
            },
            // Lower > upper bound
            {
                success: true,
                model_name: 'M',
                model_version: '1.0',
                predictions: [
                    {
                        product_id: 'P015',
                        eligible: true,
                        prediction_mode: 'ml_adaptive_ridge_fs02',
                        predicted_weekly_qty_w4: 10,
                        lower_bound_p10: 20,
                        upper_bound_p90: 5,
                        note: 'bad bounds',
                    },
                ],
            },
            // not_supported_unknown_sku with non-null quantity
            {
                success: true,
                model_name: 'M',
                model_version: '1.0',
                predictions: [
                    {
                        product_id: 'P015',
                        eligible: false,
                        prediction_mode: 'not_supported_unknown_sku',
                        predicted_weekly_qty_w4: 5,
                        lower_bound_p10: null,
                        upper_bound_p90: null,
                        note: 'invalid non-null',
                    },
                ],
            },
        ];

        for (const badPayload of badResponses) {
            const badClient = createDsForecastClient({
                dsConfig: baseConfig,
                fetchFn: async () => ({
                    status: 200,
                    headers: { get: () => null },
                    text: async () => JSON.stringify(badPayload),
                }),
            });
            await assert.rejects(
                () => badClient.requestWeeklyForecast({ records: sampleRecords.slice(0, 1) }),
                (err) => err.statusCode === 502
            );
        }
    });

    it('enforces streaming 2MB body limit via reader.cancel(), cancels non-200 bodies, and maps body timeouts to 504', async () => {
        let pulls = 0;
        let readerCancelled = false;
        const hugeChunk = Buffer.alloc(1024 * 1024 + 1, 97);
        const streamOverflowClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => ({
                status: 200,
                headers: { get: () => null },
                body: {
                    getReader: () => ({
                        read: async () => {
                            pulls += 1;
                            if (pulls <= 4) {
                                return { done: false, value: hugeChunk };
                            }
                            return { done: true, value: undefined };
                        },
                        cancel: async () => {
                            readerCancelled = true;
                        },
                    }),
                },
            }),
        });
        await assert.rejects(
            () => streamOverflowClient.requestWeeklyForecast({ records: sampleRecords.slice(0, 1) }),
            (err) => err.statusCode === 502
        );
        assert.equal(pulls, 2);
        assert.equal(readerCancelled, true);

        let non200Cancelled = false;
        const non200Client = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => ({
                status: 500,
                headers: { get: () => null },
                body: {
                    cancel: async () => {
                        non200Cancelled = true;
                    },
                },
            }),
        });
        await assert.rejects(
            () => non200Client.requestWeeklyForecast({ records: sampleRecords.slice(0, 1) }),
            (err) => err.statusCode === 502
        );
        assert.equal(non200Cancelled, true);

        let contentLenCancelled = false;
        const contentLenClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => ({
                status: 200,
                headers: {
                    get: (k) => (k === 'content-length' ? String(MAX_UPSTREAM_RESPONSE_BYTES + 10) : null),
                },
                body: {
                    cancel: async () => {
                        contentLenCancelled = true;
                    },
                },
            }),
        });
        await assert.rejects(
            () => contentLenClient.requestWeeklyForecast({ records: sampleRecords.slice(0, 1) }),
            (err) => err.statusCode === 502
        );
        assert.equal(contentLenCancelled, true);

        let streamTimeoutCancelled = false;
        const streamTimeoutClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => ({
                status: 200,
                headers: { get: () => null },
                body: {
                    getReader: () => ({
                        read: async () => {
                            const err = new Error('body read timeout');
                            err.name = 'TimeoutError';
                            throw err;
                        },
                        cancel: async () => {
                            streamTimeoutCancelled = true;
                        },
                    }),
                },
            }),
        });
        await assert.rejects(
            () => streamTimeoutClient.requestWeeklyForecast({ records: sampleRecords.slice(0, 1) }),
            (err) => err.statusCode === 504
        );
        assert.equal(streamTimeoutCancelled, true);

        const textTimeoutClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => ({
                status: 200,
                headers: { get: () => null },
                text: async () => {
                    const err = new Error('body abort');
                    err.name = 'AbortError';
                    throw err;
                },
            }),
        });
        await assert.rejects(
            () => textTimeoutClient.requestWeeklyForecast({ records: sampleRecords.slice(0, 1) }),
            (err) => err.statusCode === 504
        );
    });
});
