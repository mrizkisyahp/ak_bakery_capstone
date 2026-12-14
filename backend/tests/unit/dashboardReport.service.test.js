const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    computeDeltaPct,
    computeDeltaPoints,
    computeMarginPct,
    resolveDashboardPeriodRange,
    generateTimeBuckets,
    buildTop4WithOthers,
    buildTop5WithOthers,
    normalizeFeedbackSource,
    buildProductPareto,
} = require('../../src/services/dashboardReport.service');

describe('Dashboard Report Service — Pure Helpers', () => {
    describe('resolveDashboardPeriodRange', () => {
        it('resolves period=all with null comparison_range', () => {
            const res = resolveDashboardPeriodRange({
                period: 'all',
                now: new Date('2026-12-14T03:00:00Z'), // 2026-12-14 10:00 WIB
            });
            assert.equal(res.resolvedRange.from_date, null);
            assert.equal(res.resolvedRange.to_date, null);
            assert.equal(res.resolvedRange.label, 'Seluruh Data');
            assert.equal(res.comparisonRange, null);
        });

        it('resolves period=this_month and clamps 31 Mar to 28 Feb on non-leap year', () => {
            const res = resolveDashboardPeriodRange({
                period: 'this_month',
                now: new Date('2026-03-31T05:00:00Z'), // 2026-03-31 12:00 WIB
            });
            assert.equal(res.resolvedRange.from_date, '2026-03-01');
            assert.equal(res.resolvedRange.to_date, '2026-03-31');
            assert.equal(res.comparisonRange.from_date, '2026-02-01');
            assert.equal(res.comparisonRange.to_date, '2026-02-28');
        });

        it('resolves period=last_3_months as 90 inclusive days vs prior 90 days', () => {
            const res = resolveDashboardPeriodRange({
                period: 'last_3_months',
                now: new Date('2026-12-14T05:00:00Z'),
            });
            assert.equal(res.resolvedRange.from_date, '2026-09-16');
            assert.equal(res.resolvedRange.to_date, '2026-12-14');
            assert.equal(res.comparisonRange.from_date, '2026-06-18');
            assert.equal(res.comparisonRange.to_date, '2026-09-15');
        });

        it('resolves period=year as YTD for current year (clamping 29 Feb -> 28 Feb) and full year for past year', () => {
            const ytdLeap = resolveDashboardPeriodRange({
                period: 'year',
                year: 2024,
                now: new Date('2024-02-29T05:00:00Z'),
            });
            assert.equal(ytdLeap.resolvedRange.from_date, '2024-01-01');
            assert.equal(ytdLeap.resolvedRange.to_date, '2024-02-29');
            assert.equal(ytdLeap.comparisonRange.from_date, '2023-01-01');
            assert.equal(ytdLeap.comparisonRange.to_date, '2023-02-28');

            const pastYear = resolveDashboardPeriodRange({
                period: 'year',
                year: 2025,
                now: new Date('2026-12-14T05:00:00Z'),
            });
            assert.equal(pastYear.resolvedRange.from_date, '2025-01-01');
            assert.equal(pastYear.resolvedRange.to_date, '2025-12-31');
            assert.equal(pastYear.comparisonRange.from_date, '2024-01-01');
            assert.equal(pastYear.comparisonRange.to_date, '2024-12-31');
        });

        it('resolves period=custom with exact N-day prior comparison', () => {
            const res = resolveDashboardPeriodRange({
                period: 'custom',
                fromDate: '2026-12-01',
                toDate: '2026-12-14',
                now: new Date('2026-12-14T05:00:00Z'),
            });
            assert.equal(res.resolvedRange.from_date, '2026-12-01');
            assert.equal(res.resolvedRange.to_date, '2026-12-14');
            assert.equal(res.resolvedRange.label, '1–14 Des 2026');
            assert.equal(res.comparisonRange.from_date, '2026-11-17');
            assert.equal(res.comparisonRange.to_date, '2026-11-30');
        });
    });

    describe('Delta & Margin Calculations (Zero-Division Safe)', () => {
        it('returns null when comparison is absent or denominator is zero', () => {
            assert.equal(computeDeltaPct(100, 50, false), null);
            assert.equal(computeDeltaPct(100, 0, true), null);
            assert.equal(computeDeltaPct(150n, 100n, true), 50);
            assert.equal(computeDeltaPct(80n, -100n, true), 180);
            assert.equal(computeDeltaPoints(4.8, null, true), null);
            assert.equal(computeDeltaPoints(4.8, 4.6, false), null);
            assert.equal(computeDeltaPoints(4.8, 4.6, true), 0.2);
            assert.equal(computeMarginPct(0n, 0n), null);
            assert.equal(computeMarginPct(4000n, 10000n), 40);
        });
    });

    describe('generateTimeBuckets', () => {
        it('generates zero-fillable buckets for day, week (ISO Mon-Sun), and month', () => {
            const days = generateTimeBuckets('2026-12-01', '2026-12-03', 'day');
            assert.equal(days.length, 3);
            assert.equal(days[0].label, '01/12');

            const weeks = generateTimeBuckets('2026-12-01', '2026-12-13', 'week');
            assert.equal(weeks.length, 2);
            assert.equal(weeks[0].bucket_key, '2026-W49');
            assert.equal(weeks[0].from_date, '2026-12-01');
            assert.equal(weeks[0].to_date, '2026-12-06');
            assert.equal(weeks[1].bucket_key, '2026-W50');
            assert.equal(weeks[1].from_date, '2026-12-07');
            assert.equal(weeks[1].to_date, '2026-12-13');

            const months = generateTimeBuckets('2026-10-15', '2026-12-10', 'month');
            assert.equal(months.length, 3);
            assert.deepEqual(
                months.map((m) => m.bucket_key),
                ['2026-10', '2026-11', '2026-12']
            );
            assert.equal(months[0].label, 'Okt 2026');
        });
    });

    describe('Donut & Scope Slicers', () => {
        it('keeps all items when <= 5 and merges tail into Lainnya when > 5', () => {
            const five = [1, 2, 3, 4, 5].map((n) => ({ id: n, val: 100 - n }));
            const res5 = buildTop4WithOthers(five, () => ({ id: 'others' }));
            assert.equal(res5.length, 5);
            assert.ok(res5.every((r) => r.is_others === false));

            const six = [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, val: 100 - n }));
            const res6 = buildTop4WithOthers(six, (rest) => ({
                id: 'others',
                val: rest.reduce((s, r) => s + r.val, 0),
            }));
            assert.equal(res6.length, 5);
            assert.equal(res6[4].is_others, true);
            assert.equal(res6[4].val, 95 + 94);

            const seven = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: n, val: 10 }));
            const res7 = buildTop5WithOthers(seven, (rest) => ({
                id: 'others',
                val: rest.reduce((s, r) => s + r.val, 0),
            }));
            assert.equal(res7.length, 6);
            assert.equal(res7[5].val, 20);
        });
    });

    describe('normalizeFeedbackSource', () => {
        it('normalizes event, ig, wa, web/landing page, empty, and title-cases others', () => {
            assert.equal(normalizeFeedbackSource('apapun', true), 'Event');
            assert.equal(normalizeFeedbackSource('  IG ', false), 'Instagram');
            assert.equal(normalizeFeedbackSource('instagram', false), 'Instagram');
            assert.equal(normalizeFeedbackSource('wa', false), 'WhatsApp');
            assert.equal(normalizeFeedbackSource('WhatsApp', false), 'WhatsApp');
            assert.equal(normalizeFeedbackSource('Landing Page', false), 'Website');
            assert.equal(normalizeFeedbackSource('landing   page', false), 'Website');
            assert.equal(normalizeFeedbackSource('web', false), 'Website');
            assert.equal(normalizeFeedbackSource('   ', false), 'Sumber Lainnya');
            assert.equal(normalizeFeedbackSource(null, false), 'Sumber Lainnya');
            assert.equal(normalizeFeedbackSource('google   maps', false), 'Google Maps');
        });
    });

    describe('buildProductPareto', () => {
        it('computes 80% cutoff, tiers (TOP_CORE/CORE_80/TAIL), and caps at 10 bars', () => {
            const products = [
                { product_id: '1', product_name: 'P1', standalone_units: 30, snackbox_component_units: 0, real_units: 30 },
                { product_id: '2', product_name: 'P2', standalone_units: 25, snackbox_component_units: 0, real_units: 25 },
                { product_id: '3', product_name: 'P3', standalone_units: 15, snackbox_component_units: 0, real_units: 15 },
                { product_id: '4', product_name: 'P4', standalone_units: 12, snackbox_component_units: 0, real_units: 12 },
                { product_id: '5', product_name: 'P5', standalone_units: 8, snackbox_component_units: 0, real_units: 8 },
                { product_id: '6', product_name: 'P6', standalone_units: 5, snackbox_component_units: 0, real_units: 5 },
                { product_id: '7', product_name: 'P7', standalone_units: 3, snackbox_component_units: 0, real_units: 3 },
                { product_id: '8', product_name: 'P8', standalone_units: 2, snackbox_component_units: 0, real_units: 2 },
            ];
            const pareto = buildProductPareto(products);
            assert.equal(pareto.total_real_units, 100);
            assert.equal(pareto.cutoff_rank, 4);
            assert.equal(pareto.cutoff_product_name, 'P4');
            assert.equal(pareto.cutoff_cum_pct, 82);
            assert.equal(pareto.items.length, 7); // 4 core + 3 tail
            assert.equal(pareto.items[0].tier, 'TOP_CORE');
            assert.equal(pareto.items[2].tier, 'TOP_CORE');
            assert.equal(pareto.items[3].tier, 'CORE_80');
            assert.equal(pareto.items[4].tier, 'TAIL');

            const empty = buildProductPareto([]);
            assert.equal(empty.total_real_units, 0);
            assert.equal(empty.cutoff_rank, null);
            assert.deepEqual(empty.items, []);
        });
    });
});
