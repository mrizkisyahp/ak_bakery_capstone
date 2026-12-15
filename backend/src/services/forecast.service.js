const crypto = require('node:crypto');
const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { normalizeUuid } = require('../utils/query.util');
const { isValidDateString, getTodayWib } = require('../utils/wibDate.util');
const { defaultLogger, extractSafeErrorCode } = require('../utils/logger.util');

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SNAPSHOTS_PER_SCOPE = 20;
const STALE_FALLBACK_WARNING =
    'Menampilkan hasil prediksi tersimpan terakhir karena layanan AI sedang tidak tersedia.';

function parseYmdUtc(dateStr) {
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
}

function formatYmdUtc(utcDate) {
    return utcDate.toISOString().slice(0, 10);
}

function addDaysYmd(dateStr, deltaDays) {
    const dt = parseYmdUtc(dateStr);
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return formatYmdUtc(dt);
}

/**
 * Compute W-TUE (Wed-Tue) weekly windows anchored on asOfDate (W3).
 * Excludes W3 (lag_1) from feature extraction to avoid target leakage.
 */
function computeWTueWindows(asOfDate) {
    if (!isValidDateString(asOfDate)) {
        throw new AppError('Format as_of_date harus YYYY-MM-DD yang valid.', 400);
    }

    const utcDate = parseYmdUtc(asOfDate);
    const offsetFromWednesday = (utcDate.getUTCDay() + 4) % 7;
    const originWeekStart = formatYmdUtc(new Date(utcDate.getTime() - offsetFromWednesday * DAY_MS));
    const originWeekEnd = addDaysYmd(originWeekStart, 6);
    const targetWeekStart = addDaysYmd(originWeekStart, 7);
    const targetWeekEnd = addDaysYmd(originWeekStart, 13);
    const lag2WeekStart = addDaysYmd(originWeekStart, -7);
    const lag3WeekStart = addDaysYmd(originWeekStart, -14);
    const lag4WeekStart = addDaysYmd(originWeekStart, -21);
    const lag5WeekStart = addDaysYmd(originWeekStart, -28);
    const lag6WeekStart = addDaysYmd(originWeekStart, -35);
    const lag7WeekStart = addDaysYmd(originWeekStart, -42);

    return {
        as_of_date: asOfDate,
        origin_week_start: originWeekStart,
        origin_week_end: originWeekEnd,
        target_week_start: targetWeekStart,
        target_week_end: targetWeekEnd,
        lag_2_week_start: lag2WeekStart,
        lag_3_week_start: lag3WeekStart,
        lag_4_week_start: lag4WeekStart,
        lag_5_week_start: lag5WeekStart,
        feature_window_start: lag5WeekStart,
        feature_window_end: addDaysYmd(originWeekStart, -1),
        history_window_start: lag7WeekStart,
        history_week_starts: [
            lag7WeekStart,
            lag6WeekStart,
            lag5WeekStart,
            lag4WeekStart,
            lag3WeekStart,
            lag2WeekStart,
        ],
    };
}

/**
 * Aggregate per-product lag_2, lag_3, and rolling_mean_4 across available W-TUE lags.
 */
function buildProductForecastFeatures(products, weeklyRows, windows) {
    const byProduct = new Map();

    for (const row of weeklyRows) {
        const prodId = row.product_id;
        let weekMap = byProduct.get(prodId);
        if (!weekMap) {
            weekMap = new Map();
            byProduct.set(prodId, weekMap);
        }
        const qty = Number(row.weekly_qty);
        weekMap.set(row.week_start, Number.isFinite(qty) && qty >= 0 ? qty : 0);
    }

    const featureMap = new Map();
    for (const prod of products) {
        const weekMap = byProduct.get(prod.id);
        const lag2 = weekMap?.has(windows.lag_2_week_start) ? weekMap.get(windows.lag_2_week_start) : null;
        const lag3 = weekMap?.has(windows.lag_3_week_start) ? weekMap.get(windows.lag_3_week_start) : null;
        const lag4 = weekMap?.has(windows.lag_4_week_start) ? weekMap.get(windows.lag_4_week_start) : null;
        const lag5 = weekMap?.has(windows.lag_5_week_start) ? weekMap.get(windows.lag_5_week_start) : null;

        const observed = [lag2, lag3, lag4, lag5].filter((v) => v !== null);
        const rollingMean4 =
            observed.length > 0
                ? Math.round((observed.reduce((sum, val) => sum + val, 0) / observed.length) * 10000) / 10000
                : null;

        featureMap.set(prod.id, {
            lag_2: lag2,
            lag_3: lag3,
            rolling_mean_4: rollingMean4,
        });
    }

    return featureMap;
}

function buildProductWeeklyHistory(products, weeklyRows, windows) {
    const byProduct = new Map();

    for (const row of weeklyRows) {
        const prodId = row.product_id;
        let weekMap = byProduct.get(prodId);
        if (!weekMap) {
            weekMap = new Map();
            byProduct.set(prodId, weekMap);
        }
        const qty = Number(row.weekly_qty);
        weekMap.set(row.week_start, Number.isFinite(qty) && qty >= 0 ? qty : 0);
    }

    const weekStarts = Array.isArray(windows.history_week_starts)
        ? windows.history_week_starts
        : [
              windows.lag_5_week_start,
              windows.lag_4_week_start,
              windows.lag_3_week_start,
              windows.lag_2_week_start,
          ];

    const historyMap = new Map();
    for (const prod of products) {
        const weekMap = byProduct.get(prod.id);
        if (!weekMap || weekMap.size === 0) {
            historyMap.set(prod.id, []);
            continue;
        }
        const entries = [];
        for (const weekStart of weekStarts) {
            if (weekMap.has(weekStart)) {
                entries.push({
                    week_start: weekStart,
                    week_end: addDaysYmd(weekStart, 6),
                    actual_qty: weekMap.get(weekStart),
                });
            }
        }
        historyMap.set(prod.id, entries);
    }

    return historyMap;
}

function round1(value) {
    return Math.round(value * 10) / 10;
}

function round4(value) {
    return Math.round(value * 10000) / 10000;
}

function buildForecastScopeKey({ channelKind = 'CONSIGNMENT', partnerId = null, productIds = null } = {}) {
    const channel = String(channelKind || 'CONSIGNMENT').toUpperCase();
    const partner = partnerId ? String(partnerId).toLowerCase() : 'ALL';
    let productScope = 'ALL';
    if (Array.isArray(productIds) && productIds.length > 0) {
        const sortedIds = [...productIds].map((id) => String(id).toLowerCase()).sort();
        const digest = crypto.createHash('sha256').update(sortedIds.join(','), 'utf8').digest('hex').slice(0, 16);
        productScope = `list:${digest}`;
    }
    return `ch=${channel}|partner=${partner}|products=${productScope}`;
}

function computeForecastInputHash({
    channelKind = 'CONSIGNMENT',
    windows,
    horizonDays = 14,
    partnerId = null,
    requestedProductIds = null,
    upstreamIdentity = null,
    products = [],
    featureMap,
    historyMap,
}) {
    const sortedProducts = [...products].sort((a, b) => {
        const codeA = a.product_code || '';
        const codeB = b.product_code || '';
        if (codeA !== codeB) {
            return codeA < codeB ? -1 : 1;
        }
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const canonical = {
        schema_version: 'forecast-snapshot-v1',
        channel_kind: String(channelKind || 'CONSIGNMENT').toUpperCase(),
        as_of_date: windows.as_of_date,
        origin_week_start: windows.origin_week_start,
        target_week_start: windows.target_week_start,
        target_week_end: windows.target_week_end,
        horizon_days: horizonDays ?? 14,
        partner_id: partnerId ? String(partnerId).toLowerCase() : null,
        requested_product_ids:
            Array.isArray(requestedProductIds) && requestedProductIds.length > 0
                ? [...requestedProductIds].map((id) => String(id).toLowerCase()).sort()
                : null,
        upstream_identity: upstreamIdentity || null,
        products: sortedProducts.map((p) => {
            const feat = featureMap.get(p.id) || { lag_2: null, lag_3: null, rolling_mean_4: null };
            const hist = historyMap.get(p.id) || [];
            return {
                id: p.id,
                product_code: p.product_code || null,
                name: p.name,
                category_name: p.category_name || null,
                lag_2: feat.lag_2 === null ? null : round4(feat.lag_2),
                lag_3: feat.lag_3 === null ? null : round4(feat.lag_3),
                rolling_mean_4: feat.rolling_mean_4 === null ? null : round4(feat.rolling_mean_4),
                recent_weekly_history: hist.map((h) => ({
                    week_start: h.week_start,
                    week_end: h.week_end,
                    actual_qty: round4(h.actual_qty),
                })),
            };
        }),
    };

    return crypto.createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

function reorderPredictionsForRequest(payload, requestedProductIds) {
    if (
        !payload ||
        !Array.isArray(payload.predictions) ||
        !Array.isArray(requestedProductIds) ||
        requestedProductIds.length === 0
    ) {
        return payload;
    }
    const byId = new Map(payload.predictions.map((item) => [item.product_id, item]));
    const reordered = requestedProductIds
        .map((id) => byId.get(id))
        .filter((item) => Boolean(item));
    if (reordered.length !== payload.predictions.length) {
        return payload;
    }
    return {
        ...payload,
        predictions: reordered,
    };
}

function isFallbackableUpstreamError(err) {
    if (!err) return false;
    const status = Number(err.statusCode);
    if (Number.isInteger(status)) {
        return status >= 500;
    }
    return true;
}

function isValidPersistablePayload(payload, codedCount) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return false;
    }
    if (!Array.isArray(payload.predictions)) {
        return false;
    }
    if (codedCount > 0 && (!payload.model_name || !payload.model_version)) {
        return false;
    }
    return true;
}

function buildForecastSummary(predictions = []) {
    let totalPredicted = 0;
    let totalLower = 0;
    let totalUpper = 0;
    let eligibleCount = 0;
    let fallbackCount = 0;
    let unsupportedCount = 0;
    let topSku = null;

    for (const item of predictions) {
        const qty = item.predicted_weekly_qty_w4;
        const hasPrediction = typeof qty === 'number' && Number.isFinite(qty);

        if (!hasPrediction) {
            unsupportedCount += 1;
            continue;
        }

        if (item.prediction_mode === 'ml_adaptive_ridge_fs02') {
            eligibleCount += 1;
        } else if (item.prediction_mode === 'historical_median_fallback') {
            fallbackCount += 1;
        } else {
            unsupportedCount += 1;
        }

        totalPredicted += qty;
        if (typeof item.lower_bound_p10 === 'number' && Number.isFinite(item.lower_bound_p10)) {
            totalLower += item.lower_bound_p10;
        }
        if (typeof item.upper_bound_p90 === 'number' && Number.isFinite(item.upper_bound_p90)) {
            totalUpper += item.upper_bound_p90;
        }

        if (!topSku || qty > topSku.predicted_weekly_qty_w4) {
            topSku = {
                product_id: item.product_id,
                product_name: item.product_name,
                predicted_weekly_qty_w4: qty,
            };
        }
    }

    return {
        total_predicted_qty: round1(totalPredicted),
        total_lower_p10: round1(totalLower),
        total_upper_p90: round1(totalUpper),
        eligible_count: eligibleCount,
        fallback_count: fallbackCount,
        unsupported_count: unsupportedCount,
        top_sku: topSku,
    };
}

function createForecastService({
    db = defaultDb,
    dsForecastClient,
    maxSnapshotsPerScope = MAX_SNAPSHOTS_PER_SCOPE,
    logger = defaultLogger,
} = {}) {
    const inFlightByKey = new Map();

    async function runReadOnlySnapshot(fn) {
        const pool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await pool.connect();
            await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
            inTransaction = true;

            const result = await fn(client);

            await client.query('COMMIT');
            inTransaction = false;
            return result;
        } catch (err) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((rbErr) => {
                    rollbackError = rbErr;
                });
                inTransaction = false;
            }
            throw err;
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }
    }

    async function querySnapshot(sql, params) {
        const pool = db.pool || db;
        if (typeof pool.query === 'function') {
            return pool.query(sql, params);
        }
        if (typeof pool.connect === 'function') {
            const client = await pool.connect();
            try {
                return await client.query(sql, params);
            } finally {
                client.release();
            }
        }
        return { rows: [] };
    }

    async function findExactSnapshot(scopeKey, inputHash) {
        try {
            const res = await querySnapshot(
                `SELECT payload, generated_at
                 FROM public.forecast_snapshots
                 WHERE scope_key = $1
                   AND input_hash = $2
                 LIMIT 1`,
                [scopeKey, inputHash]
            );
            const row = res?.rows?.[0];
            if (!row || !row.payload || typeof row.payload !== 'object') {
                return null;
            }
            return {
                payload: row.payload,
                generated_at:
                    row.generated_at instanceof Date
                        ? row.generated_at.toISOString()
                        : String(row.generated_at || row.payload.generated_at || new Date().toISOString()),
            };
        } catch (err) {
            if (!err || err.code !== '42P01') {
                logger.warn('forecast_snapshot.find_exact_failed', {
                    error_code: extractSafeErrorCode(err),
                });
            }
            return null;
        }
    }

    async function findLatestSnapshot(scopeKey) {
        try {
            const res = await querySnapshot(
                `SELECT payload, generated_at
                 FROM public.forecast_snapshots
                 WHERE scope_key = $1
                 ORDER BY generated_at DESC, id DESC
                 LIMIT 1`,
                [scopeKey]
            );
            const row = res?.rows?.[0];
            if (!row || !row.payload || typeof row.payload !== 'object') {
                return null;
            }
            return {
                payload: row.payload,
                generated_at:
                    row.generated_at instanceof Date
                        ? row.generated_at.toISOString()
                        : String(row.generated_at || row.payload.generated_at || new Date().toISOString()),
            };
        } catch (err) {
            if (!err || err.code !== '42P01') {
                logger.warn('forecast_snapshot.find_latest_failed', {
                    error_code: extractSafeErrorCode(err),
                });
            }
            return null;
        }
    }

    async function persistSnapshotAndPrune({
        scopeKey,
        asOfDate,
        targetWeekStart,
        partnerId,
        inputHash,
        payload,
        forceRefresh = false,
    }) {
        const pool = db.pool || db;
        if (typeof pool.connect !== 'function') {
            return;
        }
        let client = null;
        let inTransaction = false;
        let rollbackError;
        try {
            client = await pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const conflictClause = forceRefresh
                ? `ON CONFLICT (scope_key, input_hash) DO UPDATE
                   SET model_name = EXCLUDED.model_name,
                       model_version = EXCLUDED.model_version,
                       payload = EXCLUDED.payload,
                       generated_at = EXCLUDED.generated_at`
                : 'ON CONFLICT (scope_key, input_hash) DO NOTHING';

            await client.query(
                `INSERT INTO public.forecast_snapshots (
                    scope_key,
                    as_of_date,
                    target_week_start,
                    partner_id,
                    input_hash,
                    model_name,
                    model_version,
                    payload,
                    generated_at
                 )
                 VALUES ($1, $2::date, $3::date, $4::uuid, $5, $6, $7, $8::jsonb, $9::timestamptz)
                 ${conflictClause}`,
                [
                    scopeKey,
                    asOfDate,
                    targetWeekStart,
                    partnerId || null,
                    inputHash,
                    payload.model_name || null,
                    payload.model_version || null,
                    JSON.stringify(payload),
                    payload.generated_at,
                ]
            );

            await client.query(
                `DELETE FROM public.forecast_snapshots
                 WHERE scope_key = $1
                   AND id NOT IN (
                       SELECT id
                       FROM public.forecast_snapshots
                       WHERE scope_key = $1
                       ORDER BY generated_at DESC, id DESC
                       LIMIT $2
                   )`,
                [scopeKey, maxSnapshotsPerScope]
            );

            await client.query('COMMIT');
            inTransaction = false;
        } catch (err) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((rbErr) => {
                    rollbackError = rbErr;
                });
                inTransaction = false;
            }
            if (!err || err.code !== '42P01') {
                logger.warn('forecast_snapshot.persist_failed', {
                    error_code: extractSafeErrorCode(err),
                });
            }
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }
    }

    async function requestDemandForecast({
        asOfDate,
        productIds,
        partnerId,
        horizonDays,
        forceRefresh = false,
    } = {}) {
        if (!dsForecastClient || typeof dsForecastClient.assertConfigured !== 'function') {
            throw new AppError('Layanan prediksi Data Science belum dikonfigurasi.', 503);
        }
        dsForecastClient.assertConfigured();

        const resolvedAsOfDate = asOfDate || getTodayWib();
        const windows = computeWTueWindows(resolvedAsOfDate);
        const warnings = [];

        if (horizonDays !== undefined && horizonDays !== null && horizonDays !== 14) {
            warnings.push(
                'Model forecasting produksi saat ini selalu memprediksi target pekan W4 (direct 2-step, lead time 6 hari).'
            );
        }

        const normalizedPartnerId = partnerId ? normalizeUuid(partnerId) : null;
        const normalizedProductIds =
            Array.isArray(productIds) && productIds.length > 0
                ? productIds.map((id) => normalizeUuid(id))
                : null;

        const { products, weeklyRows } = await runReadOnlySnapshot(async (client) => {
            if (normalizedPartnerId) {
                const partnerRes = await client.query(
                    'SELECT id FROM public.consignment_partners WHERE id = $1',
                    [normalizedPartnerId]
                );
                if (partnerRes.rows.length === 0) {
                    throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
                }
            }

            let targetProducts;
            if (normalizedProductIds) {
                const prodRes = await client.query(
                    `SELECT p.id, p.product_code, p.name, pc.name AS category_name
                     FROM public.products p
                     LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                     WHERE p.id = ANY($1::uuid[])`,
                    [normalizedProductIds]
                );
                if (prodRes.rows.length !== normalizedProductIds.length) {
                    throw new AppError('Sebagian produk yang diminta tidak ditemukan.', 404);
                }
                const byId = new Map(prodRes.rows.map((r) => [r.id, r]));
                targetProducts = normalizedProductIds.map((id) => byId.get(id));
            } else {
                const prodRes = await client.query(
                    `SELECT p.id, p.product_code, p.name, pc.name AS category_name
                     FROM public.products p
                     LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                     WHERE p.is_active = true
                       AND p.product_code IS NOT NULL
                     ORDER BY p.product_code ASC, p.name ASC, p.id ASC
                     LIMIT 100`
                );
                targetProducts = prodRes.rows;
            }

            const codedProductIds = targetProducts
                .filter((p) => Boolean(p.product_code))
                .map((p) => p.id);

            if (codedProductIds.length === 0) {
                return { products: targetProducts, weeklyRows: [] };
            }

            const params = [
                windows.history_window_start,
                windows.feature_window_end,
                codedProductIds,
            ];
            let partnerJoin = '';
            let partnerClause = '';
            if (normalizedPartnerId) {
                params.push(normalizedPartnerId);
                partnerJoin = 'INNER JOIN public.consignment_branches cb ON cb.id = s.branch_id';
                partnerClause = 'AND cb.partner_id = $4::uuid';
            }

            const weeklyRes = await client.query(
                `SELECT
                    si.product_id,
                    to_char(
                        (s.transaction_date - (((EXTRACT(DOW FROM s.transaction_date)::int + 4) % 7)))::date,
                        'YYYY-MM-DD'
                    ) AS week_start,
                    SUM(si.quantity)::bigint AS weekly_qty
                 FROM public.sales s
                 INNER JOIN public.sales_channels sc
                     ON sc.id = s.channel_id
                 INNER JOIN public.sale_items si
                     ON si.sale_id = s.id
                 ${partnerJoin}
                 WHERE s.status = 'POSTED'
                   AND sc.channel_kind = 'CONSIGNMENT'
                   AND s.transaction_date >= $1::date
                   AND s.transaction_date <= $2::date
                   AND si.product_id = ANY($3::uuid[])
                   ${partnerClause}
                 GROUP BY
                    si.product_id,
                    (s.transaction_date - (((EXTRACT(DOW FROM s.transaction_date)::int + 4) % 7)))::date`,
                params
            );

            return {
                products: targetProducts,
                weeklyRows: weeklyRes.rows,
            };
        });

        const baseMeta = {
            channel_kind: 'CONSIGNMENT',
            week_definition: 'W-TUE',
            lead_time_days: 6,
            as_of_date: windows.as_of_date,
            origin_week_start: windows.origin_week_start,
            origin_week_end: windows.origin_week_end,
            target_week_start: windows.target_week_start,
            target_week_end: windows.target_week_end,
        };

        if (products.length === 0) {
            warnings.push('Belum ada produk aktif dengan kode SKU untuk diprediksi.');
            return {
                model_name: null,
                model_version: null,
                ...baseMeta,
                generated_at: new Date().toISOString(),
                cache_hit: false,
                stale: false,
                warnings,
                summary: buildForecastSummary([]),
                predictions: [],
            };
        }

        const featureMap = buildProductForecastFeatures(products, weeklyRows, windows);
        const historyMap = buildProductWeeklyHistory(products, weeklyRows, windows);
        const codedProducts = products.filter((p) => Boolean(p.product_code));
        const uncodedCount = products.length - codedProducts.length;
        if (uncodedCount > 0) {
            warnings.push(`${uncodedCount} produk belum memiliki kode SKU Transmart sehingga dilewati dari inferensi model.`);
        }

        const scopeKey = buildForecastScopeKey({
            channelKind: 'CONSIGNMENT',
            partnerId: normalizedPartnerId,
            productIds: normalizedProductIds,
        });
        const upstreamIdentity =
            typeof dsForecastClient.getCacheIdentity === 'function'
                ? dsForecastClient.getCacheIdentity()
                : null;
        const inputHash = computeForecastInputHash({
            channelKind: 'CONSIGNMENT',
            windows,
            horizonDays: horizonDays ?? 14,
            partnerId: normalizedPartnerId,
            requestedProductIds: normalizedProductIds,
            upstreamIdentity,
            products,
            featureMap,
            historyMap,
        });

        if (!forceRefresh) {
            const exactCached = await findExactSnapshot(scopeKey, inputHash);
            if (exactCached) {
                const orderedPayload = reorderPredictionsForRequest(
                    exactCached.payload,
                    normalizedProductIds
                );
                return {
                    ...orderedPayload,
                    generated_at: exactCached.generated_at,
                    cache_hit: true,
                    stale: false,
                };
            }
        }

        const flightKey = `${scopeKey}:${inputHash}:${forceRefresh ? 'force' : 'normal'}`;
        if (inFlightByKey.has(flightKey)) {
            const sharedResult = await inFlightByKey.get(flightKey);
            return reorderPredictionsForRequest(structuredClone(sharedResult), normalizedProductIds);
        }

        const executionPromise = (async () => {
            let upstreamResult = null;
            try {
                if (codedProducts.length > 0) {
                    const records = codedProducts.map((p) => {
                        const feat = featureMap.get(p.id);
                        return {
                            product_id: p.product_code,
                            lag_2: feat.lag_2,
                            lag_3: feat.lag_3,
                            rolling_mean_4: feat.rolling_mean_4,
                        };
                    });
                    upstreamResult = await dsForecastClient.requestWeeklyForecast({ records });
                }
            } catch (upstreamErr) {
                if (isFallbackableUpstreamError(upstreamErr)) {
                    const fallbackSnapshot = await findLatestSnapshot(scopeKey);
                    if (fallbackSnapshot) {
                        const orderedFallback = reorderPredictionsForRequest(
                            fallbackSnapshot.payload,
                            normalizedProductIds
                        );
                        const fallbackWarnings = Array.isArray(orderedFallback.warnings)
                            ? [...orderedFallback.warnings]
                            : [];
                        if (!fallbackWarnings.includes(STALE_FALLBACK_WARNING)) {
                            fallbackWarnings.push(STALE_FALLBACK_WARNING);
                        }
                        return {
                            ...orderedFallback,
                            generated_at: fallbackSnapshot.generated_at,
                            warnings: fallbackWarnings,
                            cache_hit: true,
                            stale: true,
                        };
                    }
                }
                throw upstreamErr;
            }

            const upstreamBySku = new Map(
                (upstreamResult?.predictions || []).map((pred) => [pred.product_id, pred])
            );

            const predictions = products.map((prod) => {
                const features = featureMap.get(prod.id);
                const recentWeeklyHistory = historyMap.get(prod.id) || [];
                if (!prod.product_code) {
                    return {
                        product_id: prod.id,
                        product_code: null,
                        product_name: prod.name,
                        category_name: prod.category_name || null,
                        forecast_date: windows.target_week_start,
                        target_week_start: windows.target_week_start,
                        target_week_end: windows.target_week_end,
                        eligible: false,
                        prediction_mode: 'not_supported_unknown_sku',
                        predicted_weekly_qty_w4: null,
                        lower_bound_p10: null,
                        upper_bound_p90: null,
                        note: 'Produk belum memiliki kode SKU Transmart untuk forecasting.',
                        features,
                        recent_weekly_history: recentWeeklyHistory,
                    };
                }

                const pred = upstreamBySku.get(prod.product_code);
                return {
                    product_id: prod.id,
                    product_code: prod.product_code,
                    product_name: prod.name,
                    category_name: prod.category_name || null,
                    forecast_date: windows.target_week_start,
                    target_week_start: windows.target_week_start,
                    target_week_end: windows.target_week_end,
                    eligible: pred.eligible,
                    prediction_mode: pred.prediction_mode,
                    predicted_weekly_qty_w4: pred.predicted_weekly_qty_w4,
                    lower_bound_p10: pred.lower_bound_p10,
                    upper_bound_p90: pred.upper_bound_p90,
                    note: pred.note,
                    features,
                    recent_weekly_history: recentWeeklyHistory,
                };
            });

            const freshPayload = {
                model_name: upstreamResult?.model_name || null,
                model_version: upstreamResult?.model_version || null,
                ...baseMeta,
                generated_at: new Date().toISOString(),
                warnings,
                summary: buildForecastSummary(predictions),
                predictions,
            };

            if (isValidPersistablePayload(freshPayload, codedProducts.length)) {
                await persistSnapshotAndPrune({
                    scopeKey,
                    asOfDate: windows.as_of_date,
                    targetWeekStart: windows.target_week_start,
                    partnerId: normalizedPartnerId,
                    inputHash,
                    payload: freshPayload,
                    forceRefresh,
                });
            }

            return {
                ...freshPayload,
                cache_hit: false,
                stale: false,
            };
        })();

        inFlightByKey.set(flightKey, executionPromise);
        try {
            const result = await executionPromise;
            return reorderPredictionsForRequest(structuredClone(result), normalizedProductIds);
        } finally {
            if (inFlightByKey.get(flightKey) === executionPromise) {
                inFlightByKey.delete(flightKey);
            }
        }
    }

    return {
        requestDemandForecast,
    };
}

module.exports = {
    MAX_SNAPSHOTS_PER_SCOPE,
    STALE_FALLBACK_WARNING,
    computeWTueWindows,
    buildProductForecastFeatures,
    buildProductWeeklyHistory,
    buildForecastSummary,
    buildForecastScopeKey,
    computeForecastInputHash,
    createForecastService,
};
