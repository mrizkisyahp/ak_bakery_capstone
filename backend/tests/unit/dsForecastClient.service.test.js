const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    MAX_UPSTREAM_RESPONSE_BYTES,
    createDsForecastClient,
} = require('../../src/services/dsForecastClient.service');
const { loadDsConfig } = require('../../src/config/ds.config');

describe('DS Forecast Client Unit Tests', () => {
    const baseConfig = loadDsConfig({
        DS_SERVICE_BASE_URL: 'https://ds-service.internal.example',
        DS_SERVICE_API_KEY: 'super-secret-ds-key',
        DS_SERVICE_FORECAST_TIMEOUT_MS: '5000',
    });

    it('fails closed with 503 when DS service is unconfigured', async () => {
        const client = createDsForecastClient({
            dsConfig: loadDsConfig({}),
            fetchFn: async () => {
                throw new Error('should not be called');
            },
        });

        await assert.rejects(
            () => client.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 503
        );
    });

    it('sends redirect=error + X-API-Key and returns normalized whitelisted forecast', async () => {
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
                            model_name: 'XGBoost-Demand',
                            model_version: 'v1.0.0',
                            generated_at: '2026-12-06T12:00:00Z',
                            warnings: ['Limited event history for new SKU'],
                            predictions: [
                                {
                                    product_id: '11111111-1111-4111-8111-111111111111',
                                    product_name: 'Roti Cokelat',
                                    forecast_date: '2026-12-07',
                                    predicted_quantity: 42.5,
                                    lower_bound: 35,
                                    upper_bound: 50,
                                    internal_debug: 'should-strip',
                                },
                            ],
                            extra_internal_field: 'secret',
                        }),
                };
            },
        });

        const result = await client.requestDemandForecast({ horizon_days: 7 });
        assert.equal(capturedUrl, 'https://ds-service.internal.example/api/v1/forecasts/demand');
        assert.equal(capturedInit.method, 'POST');
        assert.equal(capturedInit.redirect, 'error');
        assert.equal(capturedInit.headers['X-API-Key'], 'super-secret-ds-key');
        assert.equal(result.model_name, 'XGBoost-Demand');
        assert.equal(result.predictions.length, 1);
        assert.equal('internal_debug' in result.predictions[0], false);
        assert.equal('extra_internal_field' in result, false);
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
            () => timeoutClient.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 504 && !err.message.includes('ds-service.internal.example')
        );

        const netClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => {
                throw new Error('ECONNREFUSED super-secret-ds-key');
            },
        });

        await assert.rejects(
            () => netClient.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 502 && !err.message.includes('super-secret-ds-key')
        );
    });

    it('maps upstream HTTP statuses, oversized responses, and malformed bounds safely', async () => {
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
                () => c.requestDemandForecast({ horizon_days: 7 }),
                (err) => err.statusCode === expectedStatus && !err.message.includes('stack-trace')
            );
        }

        const oversizedClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => ({
                status: 200,
                headers: { get: (k) => (k === 'content-length' ? String(MAX_UPSTREAM_RESPONSE_BYTES + 1) : null) },
                text: async () => '{}',
            }),
        });
        await assert.rejects(
            () => oversizedClient.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 502
        );

        const badBoundsClient = createDsForecastClient({
            dsConfig: baseConfig,
            fetchFn: async () => ({
                status: 200,
                headers: { get: () => null },
                text: async () =>
                    JSON.stringify({
                        predictions: [
                            {
                                product_id: 'p1',
                                forecast_date: '2026-12-07',
                                predicted_quantity: 10,
                                lower_bound: 20,
                                upper_bound: 5,
                            },
                        ],
                    }),
            }),
        });
        await assert.rejects(
            () => badBoundsClient.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 502
        );
    });

    it('enforces streaming 2MB body limit via reader.cancel(), cancels non-200 bodies, and maps body timeouts to 504', async () => {
        // 1. Streaming chunked response without Content-Length cancels immediately on >2MB
        let pulls = 0;
        let readerCancelled = false;
        const hugeChunk = Buffer.alloc(1024 * 1024 + 1, 97); // 1MB + 1B -> 2 pulls exceed 2MB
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
            () => streamOverflowClient.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 502
        );
        assert.equal(pulls, 2);
        assert.equal(readerCancelled, true);

        // 2. Non-200 status and Content-Length > 2MB both cancel response.body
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
            () => non200Client.requestDemandForecast({ horizon_days: 7 }),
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
            () => contentLenClient.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 502
        );
        assert.equal(contentLenCancelled, true);

        // 3. Body-phase TimeoutError (both stream reader and .text fallback) maps to 504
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
            () => streamTimeoutClient.requestDemandForecast({ horizon_days: 7 }),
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
            () => textTimeoutClient.requestDemandForecast({ horizon_days: 7 }),
            (err) => err.statusCode === 504
        );
    });
});
