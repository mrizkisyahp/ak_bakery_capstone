const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    STALE_FALLBACK_WARNING,
    computeWTueWindows,
    buildProductForecastFeatures,
    buildProductWeeklyHistory,
    buildForecastSummary,
    buildForecastScopeKey,
    computeForecastInputHash,
    createForecastService,
} = require('../../src/services/forecast.service');

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const PARTNER_UUID = '44444444-4444-4444-8444-444444444444';

describe('Forecast Service Unit Tests', () => {
    it('computes W-TUE (Wed-Tue) windows consistently across all 7 days of the week', () => {
        // Week W3 runs Wed 2026-12-02 .. Tue 2026-12-08
        const sameWeekDates = [
            '2026-12-02', // Wed
            '2026-12-03', // Thu
            '2026-12-04', // Fri
            '2026-12-05', // Sat
            '2026-12-06', // Sun
            '2026-12-07', // Mon
            '2026-12-08', // Tue
        ];
        for (const dt of sameWeekDates) {
            const w = computeWTueWindows(dt);
            assert.equal(w.origin_week_start, '2026-12-02');
            assert.equal(w.origin_week_end, '2026-12-08');
            assert.equal(w.target_week_start, '2026-12-09');
            assert.equal(w.target_week_end, '2026-12-15');
            assert.equal(w.lag_2_week_start, '2026-11-25');
            assert.equal(w.lag_3_week_start, '2026-11-18');
            assert.equal(w.lag_4_week_start, '2026-11-11');
            assert.equal(w.lag_5_week_start, '2026-11-04');
            assert.equal(w.feature_window_start, '2026-11-04');
            // Feature window must end Tue 2026-12-01 (strictly excluding W3 / lag_1)
            assert.equal(w.feature_window_end, '2026-12-01');
        }

        // Next Wed rolls over into the next W-TUE week
        const nextWed = computeWTueWindows('2026-12-09');
        assert.equal(nextWed.origin_week_start, '2026-12-09');
        assert.equal(nextWed.target_week_start, '2026-12-16');
        assert.equal(nextWed.feature_window_end, '2026-12-08');
    });

    it('rejects invalid as_of_date with 400', () => {
        assert.throws(
            () => computeWTueWindows('2026-02-30'),
            (err) => err.statusCode === 400
        );
    });

    it('builds lag_2, lag_3, and skipna rolling_mean_4 accurately', () => {
        const windows = computeWTueWindows('2026-12-08');
        const products = [
            { id: UUID_1, product_code: 'P015', name: 'Bolen Coklat Keju' },
            { id: UUID_2, product_code: 'P001', name: 'Roti Abon' },
            { id: UUID_3, product_code: 'P099', name: 'Roti Baru' },
        ];
        const weeklyRows = [
            // UUID_1: full 4 weeks (6, 10, 6, 8 -> mean = 7.5)
            { product_id: UUID_1, week_start: '2026-11-25', weekly_qty: '6' },
            { product_id: UUID_1, week_start: '2026-11-18', weekly_qty: '10' },
            { product_id: UUID_1, week_start: '2026-11-11', weekly_qty: '6' },
            { product_id: UUID_1, week_start: '2026-11-04', weekly_qty: '8' },
            // UUID_2: missing lag_2 & lag_4 -> observed [lag_3=5, lag_5=2] -> mean = 3.5
            { product_id: UUID_2, week_start: '2026-11-18', weekly_qty: '5' },
            { product_id: UUID_2, week_start: '2026-11-04', weekly_qty: '2' },
        ];

        const map = buildProductForecastFeatures(products, weeklyRows, windows);
        assert.deepEqual(map.get(UUID_1), { lag_2: 6, lag_3: 10, rolling_mean_4: 7.5 });
        assert.deepEqual(map.get(UUID_2), { lag_2: null, lag_3: 5, rolling_mean_4: 3.5 });
        assert.deepEqual(map.get(UUID_3), { lag_2: null, lag_3: null, rolling_mean_4: null });
    });

    it('fails closed with 503 before touching DB when dsForecastClient is unconfigured', async () => {
        let dbTouched = false;
        const service = createForecastService({
            db: {
                pool: {
                    connect: async () => {
                        dbTouched = true;
                        throw new Error('DB should not be called');
                    },
                },
            },
            dsForecastClient: {
                assertConfigured: () => {
                    const err = new Error('not configured');
                    err.statusCode = 503;
                    throw err;
                },
            },
        });

        await assert.rejects(
            () => service.requestDemandForecast({ asOfDate: '2026-12-08' }),
            (err) => err.statusCode === 503
        );
        assert.equal(dbTouched, false);
    });

    it('returns empty predictions with warning when no active coded products exist without calling upstream', async () => {
        let upstreamCalled = false;
        const fakeDb = {
            pool: {
                connect: async () => ({
                    query: async (sql) => {
                        if (sql.includes('FROM public.products')) {
                            return { rows: [] };
                        }
                        return { rows: [] };
                    },
                    release: () => {},
                }),
            },
        };
        const service = createForecastService({
            db: fakeDb,
            dsForecastClient: {
                assertConfigured: () => {},
                requestWeeklyForecast: async () => {
                    upstreamCalled = true;
                    return {};
                },
            },
        });

        const res = await service.requestDemandForecast({ asOfDate: '2026-12-08' });
        assert.equal(upstreamCalled, false);
        assert.deepEqual(res.predictions, []);
        assert.deepEqual(res.summary, {
            total_predicted_qty: 0,
            total_lower_p10: 0,
            total_upper_p90: 0,
            eligible_count: 0,
            fallback_count: 0,
            unsupported_count: 0,
            top_sku: null,
        });
        assert.equal(res.model_name, null);
        assert.ok(res.warnings.some((w) => w.includes('Belum ada produk aktif dengan kode SKU')));
    });

    it('throws 404 when partner_id or requested product_ids are not found', async () => {
        const makePool = (onQuery) => ({
            pool: {
                connect: async () => ({
                    query: onQuery,
                    release: () => {},
                }),
            },
        });
        const clientOk = { assertConfigured: () => {}, requestWeeklyForecast: async () => ({}) };

        const missingPartnerSvc = createForecastService({
            db: makePool(async (sql) => {
                if (sql.includes('consignment_partners')) return { rows: [] };
                return { rows: [] };
            }),
            dsForecastClient: clientOk,
        });
        await assert.rejects(
            () => missingPartnerSvc.requestDemandForecast({ asOfDate: '2026-12-08', partnerId: PARTNER_UUID }),
            (err) => err.statusCode === 404
        );

        const missingProdSvc = createForecastService({
            db: makePool(async (sql) => {
                if (sql.includes('FROM public.products')) {
                    return { rows: [{ id: UUID_1, product_code: 'P015', name: 'Bolen' }] };
                }
                return { rows: [] };
            }),
            dsForecastClient: clientOk,
        });
        await assert.rejects(
            () => missingProdSvc.requestDemandForecast({ asOfDate: '2026-12-08', productIds: [UUID_1, UUID_2] }),
            (err) => err.statusCode === 404
        );
    });

    it('translates UUID <-> product_code, preserves requested order, handles uncoded products, and emits non-14 horizon warning', async () => {
        let capturedUpstreamRecords = null;
        let partnerParamSeen = null;

        const fakeDb = {
            pool: {
                connect: async () => ({
                    query: async (sql, params) => {
                        if (sql.includes('consignment_partners')) {
                            return { rows: [{ id: PARTNER_UUID }] };
                        }
                        if (sql.includes('FROM public.products')) {
                            return {
                                rows: [
                                    { id: UUID_1, product_code: 'P015', name: 'Bolen Coklat Keju', category_name: 'Pastry' },
                                    { id: UUID_2, product_code: null, name: 'Roti Tanpa SKU', category_name: 'Roti Manis' },
                                    { id: UUID_3, product_code: 'P001', name: 'Abon Ayam', category_name: 'Savory' },
                                ],
                            };
                        }
                        if (sql.includes('FROM public.sales s')) {
                            partnerParamSeen = params[3] || null;
                            return {
                                rows: [
                                    { product_id: UUID_1, week_start: '2026-11-25', weekly_qty: '6' },
                                    { product_id: UUID_1, week_start: '2026-11-18', weekly_qty: '10' },
                                    { product_id: UUID_3, week_start: '2026-11-11', weekly_qty: '7' },
                                ],
                            };
                        }
                        return { rows: [] };
                    },
                    release: () => {},
                }),
            },
        };

        const service = createForecastService({
            db: fakeDb,
            dsForecastClient: {
                assertConfigured: () => {},
                requestWeeklyForecast: async ({ records }) => {
                    capturedUpstreamRecords = records;
                    return {
                        model_name: 'Adaptive50+Ridge(a=50.0) log1p',
                        model_version: '1.1.0',
                        predictions: [
                            {
                                product_id: 'P001',
                                eligible: false,
                                prediction_mode: 'historical_median_fallback',
                                predicted_weekly_qty_w4: 7,
                                lower_bound_p10: 2.68,
                                upper_bound_p90: 10.71,
                                note: 'SKU di luar cakupan ML (19 pekan histori); memakai median historis.',
                            },
                            {
                                product_id: 'P015',
                                eligible: true,
                                prediction_mode: 'ml_adaptive_ridge_fs02',
                                predicted_weekly_qty_w4: 8.69,
                                lower_bound_p10: 3.46,
                                upper_bound_p90: 13.19,
                                note: 'Estimasi penjualan tercatat pekan W4 (lead time 6 hari).',
                            },
                        ],
                    };
                },
            },
        });

        // Requested order: UUID_3 (P001), UUID_2 (uncoded), UUID_1 (P015)
        const result = await service.requestDemandForecast({
            asOfDate: '2026-12-08',
            productIds: [UUID_3, UUID_2, UUID_1],
            partnerId: PARTNER_UUID,
            horizonDays: 7,
        });

        assert.equal(partnerParamSeen, PARTNER_UUID);
        assert.deepEqual(capturedUpstreamRecords, [
            { product_id: 'P001', lag_2: null, lag_3: null, rolling_mean_4: 7 },
            { product_id: 'P015', lag_2: 6, lag_3: 10, rolling_mean_4: 8 },
        ]);

        assert.equal(result.channel_kind, 'CONSIGNMENT');
        assert.equal(result.week_definition, 'W-TUE');
        assert.equal(result.lead_time_days, 6);
        assert.equal(result.target_week_start, '2026-12-09');
        assert.equal(result.target_week_end, '2026-12-15');
        assert.ok(result.warnings.some((w) => w.includes('selalu memprediksi target pekan W4')));
        assert.ok(result.warnings.some((w) => w.includes('1 produk belum memiliki kode SKU Transmart')));

        assert.equal(result.predictions.length, 3);
        assert.equal(result.predictions[0].product_id, UUID_3);
        assert.equal(result.predictions[0].product_code, 'P001');
        assert.equal(result.predictions[0].category_name, 'Savory');
        assert.equal(result.predictions[0].prediction_mode, 'historical_median_fallback');
        assert.deepEqual(result.predictions[0].recent_weekly_history, [
            { week_start: '2026-11-11', week_end: '2026-11-17', actual_qty: 7 },
        ]);
        assert.equal(result.predictions[1].product_id, UUID_2);
        assert.equal(result.predictions[1].product_code, null);
        assert.equal(result.predictions[1].category_name, 'Roti Manis');
        assert.equal(result.predictions[1].prediction_mode, 'not_supported_unknown_sku');
        assert.equal(result.predictions[1].predicted_weekly_qty_w4, null);
        assert.deepEqual(result.predictions[1].recent_weekly_history, []);
        assert.equal(result.predictions[2].product_id, UUID_1);
        assert.equal(result.predictions[2].product_code, 'P015');
        assert.equal(result.predictions[2].category_name, 'Pastry');
        assert.equal(result.predictions[2].predicted_weekly_qty_w4, 8.69);
        assert.equal(result.predictions[2].forecast_date, '2026-12-09');
        assert.deepEqual(result.predictions[2].recent_weekly_history, [
            { week_start: '2026-11-18', week_end: '2026-11-24', actual_qty: 10 },
            { week_start: '2026-11-25', week_end: '2026-12-01', actual_qty: 6 },
        ]);
        assert.deepEqual(result.summary, {
            total_predicted_qty: 15.7,
            total_lower_p10: 6.1,
            total_upper_p90: 23.9,
            eligible_count: 1,
            fallback_count: 1,
            unsupported_count: 1,
            top_sku: {
                product_id: UUID_1,
                product_name: 'Bolen Coklat Keju',
                predicted_weekly_qty_w4: 8.69,
            },
        });
    });

    it('builds chronological 6-week W-TUE history and excludes null predictions from summary', () => {
        const windows = computeWTueWindows('2026-12-08');
        assert.equal(windows.history_window_start, '2026-10-21');
        assert.equal(windows.history_week_starts.length, 6);

        const products = [{ id: UUID_1, product_code: 'P015', name: 'Salt Bread' }];
        const rows = [
            { product_id: UUID_1, week_start: '2026-11-25', weekly_qty: '32' },
            { product_id: UUID_1, week_start: '2026-10-21', weekly_qty: '20' },
            { product_id: UUID_1, week_start: '2026-11-04', weekly_qty: '28' },
        ];
        const historyMap = buildProductWeeklyHistory(products, rows, windows);
        assert.deepEqual(historyMap.get(UUID_1), [
            { week_start: '2026-10-21', week_end: '2026-10-27', actual_qty: 20 },
            { week_start: '2026-11-04', week_end: '2026-11-10', actual_qty: 28 },
            { week_start: '2026-11-25', week_end: '2026-12-01', actual_qty: 32 },
        ]);

        const summary = buildForecastSummary([
            {
                product_id: UUID_1,
                product_name: 'No SKU',
                prediction_mode: 'not_supported_unknown_sku',
                predicted_weekly_qty_w4: null,
                lower_bound_p10: null,
                upper_bound_p90: null,
            },
        ]);
        assert.deepEqual(summary, {
            total_predicted_qty: 0,
            total_lower_p10: 0,
            total_upper_p90: 0,
            eligible_count: 0,
            fallback_count: 0,
            unsupported_count: 1,
            top_sku: null,
        });
    });

    it('computes deterministic canonical input_hash regardless of product order and invalidates on scope/horizon/upstream changes', () => {
        const windows = computeWTueWindows('2026-12-08');
        const p1 = { id: UUID_1, product_code: 'P015', name: 'Bolen', category_name: 'Pastry' };
        const p2 = { id: UUID_2, product_code: 'P001', name: 'Roti Abon', category_name: 'Roti' };
        const featureMap = new Map([
            [UUID_1, { lag_2: 6, lag_3: 10, rolling_mean_4: 7.50001 }],
            [UUID_2, { lag_2: null, lag_3: 5, rolling_mean_4: 3.5 }],
        ]);
        const historyMap = new Map([
            [UUID_1, [{ week_start: '2026-11-25', week_end: '2026-12-01', actual_qty: 6 }]],
            [UUID_2, []],
        ]);

        const h1 = computeForecastInputHash({
            windows,
            horizonDays: 14,
            partnerId: PARTNER_UUID,
            requestedProductIds: [UUID_1, UUID_2],
            upstreamIdentity: { base_url: 'https://hf.space' },
            products: [p1, p2],
            featureMap,
            historyMap,
        });
        const h2 = computeForecastInputHash({
            windows,
            horizonDays: 14,
            partnerId: PARTNER_UUID.toUpperCase(),
            requestedProductIds: [UUID_2, UUID_1],
            upstreamIdentity: { base_url: 'https://hf.space' },
            products: [p2, p1],
            featureMap: new Map([
                [UUID_1, { lag_2: 6, lag_3: 10, rolling_mean_4: 7.50004 }],
                [UUID_2, { lag_2: null, lag_3: 5, rolling_mean_4: 3.5 }],
            ]),
            historyMap,
        });
        assert.equal(h1, h2);
        assert.match(h1, /^[0-9a-f]{64}$/);

        // Different horizon, upstream target, or partner must change hash
        const hDiffHorizon = computeForecastInputHash({
            windows,
            horizonDays: 21,
            partnerId: PARTNER_UUID,
            requestedProductIds: [UUID_1, UUID_2],
            upstreamIdentity: { base_url: 'https://hf.space' },
            products: [p1, p2],
            featureMap,
            historyMap,
        });
        const hDiffUpstream = computeForecastInputHash({
            windows,
            horizonDays: 14,
            partnerId: PARTNER_UUID,
            requestedProductIds: [UUID_1, UUID_2],
            upstreamIdentity: { base_url: 'https://hf-v2.space' },
            products: [p1, p2],
            featureMap,
            historyMap,
        });
        assert.notEqual(h1, hDiffHorizon);
        assert.notEqual(h1, hDiffUpstream);

        // Scope key is order-independent for productIds
        assert.equal(
            buildForecastScopeKey({ partnerId: PARTNER_UUID, productIds: [UUID_1, UUID_2] }),
            buildForecastScopeKey({ partnerId: PARTNER_UUID, productIds: [UUID_2, UUID_1] })
        );
    });

    it('deduplicates concurrent upstream requests via single-flight and falls back with stale=true when upstream fails', async () => {
        let upstreamCalls = 0;
        let savedSnapshot = null;

        const fakeDb = {
            pool: {
                query: async (sql) => {
                    if (sql.includes('FROM public.forecast_snapshots') && sql.includes('input_hash = $2')) {
                        return { rows: [] };
                    }
                    if (sql.includes('FROM public.forecast_snapshots') && sql.includes('ORDER BY generated_at DESC')) {
                        return savedSnapshot ? { rows: [savedSnapshot] } : { rows: [] };
                    }
                    return { rows: [] };
                },
                connect: async () => ({
                    query: async (sql, params) => {
                        if (sql.includes('FROM public.products')) {
                            return {
                                rows: [{ id: UUID_1, product_code: 'P015', name: 'Bolen', category_name: 'Pastry' }],
                            };
                        }
                        if (sql.includes('INSERT INTO public.forecast_snapshots')) {
                            savedSnapshot = {
                                payload: JSON.parse(params[7]),
                                generated_at: params[8],
                            };
                            return { rowCount: 1 };
                        }
                        return { rows: [] };
                    },
                    release: () => {},
                }),
            },
        };

        let shouldFail = false;
        const service = createForecastService({
            db: fakeDb,
            dsForecastClient: {
                assertConfigured: () => {},
                getCacheIdentity: () => ({ base_url: 'https://hf.space' }),
                requestWeeklyForecast: async () => {
                    upstreamCalls += 1;
                    await new Promise((r) => setTimeout(r, 30));
                    if (shouldFail) {
                        const err = new Error('timeout');
                        err.statusCode = 504;
                        throw err;
                    }
                    return {
                        model_name: 'Adaptive50+Ridge',
                        model_version: '1.1.0',
                        predictions: [
                            {
                                product_id: 'P015',
                                eligible: true,
                                prediction_mode: 'ml_adaptive_ridge_fs02',
                                predicted_weekly_qty_w4: 12,
                                lower_bound_p10: 6,
                                upper_bound_p90: 18,
                                note: 'OK',
                            },
                        ],
                    };
                },
            },
        });

        // Two concurrent calls with identical hash -> only 1 upstream call (single-flight)
        const [r1, r2] = await Promise.all([
            service.requestDemandForecast({ asOfDate: '2026-12-08' }),
            service.requestDemandForecast({ asOfDate: '2026-12-08' }),
        ]);
        assert.equal(upstreamCalls, 1);
        assert.equal(r1.cache_hit, false);
        assert.equal(r1.stale, false);
        assert.equal(r2.predictions[0].predicted_weekly_qty_w4, 12);
        assert.ok(savedSnapshot);

        // Single-flight callers receive isolated clones (no shared mutable references)
        r1.predictions[0].predicted_weekly_qty_w4 = 999;
        r1.warnings.push('mutated');
        assert.equal(r2.predictions[0].predicted_weekly_qty_w4, 12);
        assert.equal(r2.warnings.includes('mutated'), false);

        // Upstream now fails with 504 -> falls back to latest saved snapshot with stale=true
        shouldFail = true;
        const fallbackRes = await service.requestDemandForecast({ asOfDate: '2026-12-08', forceRefresh: true });
        assert.equal(fallbackRes.cache_hit, true);
        assert.equal(fallbackRes.stale, true);
        assert.equal(fallbackRes.generated_at, savedSnapshot.generated_at);
        assert.ok(fallbackRes.warnings.includes(STALE_FALLBACK_WARNING));
        assert.equal(fallbackRes.predictions[0].predicted_weekly_qty_w4, 12);
    });
});
