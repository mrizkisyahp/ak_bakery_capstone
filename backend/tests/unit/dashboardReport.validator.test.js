const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    dashboardOverviewQuerySchema,
    dashboardFinanceDrilldownQuerySchema,
    dashboardProductsDrilldownQuerySchema,
    dashboardPriceHistoryQuerySchema,
    dashboardFeedbackDrilldownQuerySchema,
} = require('../../src/validators/dashboardReport.validator');

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('Dashboard Report Validators', () => {
    describe('dashboardOverviewQuerySchema', () => {
        it('applies defaults (this_month, week) when empty', () => {
            const { error, value } = dashboardOverviewQuerySchema.validate({});
            assert.equal(error, undefined);
            assert.deepEqual(value, {
                period: 'this_month',
                trend_granularity: 'week',
            });
        });

        it('rejects period=year without year and accepts valid year', () => {
            const missing = dashboardOverviewQuerySchema.validate({ period: 'year' });
            assert.ok(missing.error);

            const outOfRange = dashboardOverviewQuerySchema.validate({ period: 'year', year: '2019' });
            assert.ok(outOfRange.error);

            const valid = dashboardOverviewQuerySchema.validate({ period: 'year', year: '2026', trend_granularity: 'month' });
            assert.equal(valid.error, undefined);
            assert.equal(valid.value.year, 2026);
            assert.equal(valid.value.trend_granularity, 'month');
        });

        it('validates period=custom date presence, order, and max range', () => {
            assert.ok(dashboardOverviewQuerySchema.validate({ period: 'custom' }).error);
            assert.ok(dashboardOverviewQuerySchema.validate({ period: 'custom', from_date: '2026-12-01' }).error);

            const inverted = dashboardOverviewQuerySchema.validate({
                period: 'custom',
                from_date: '2026-12-14',
                to_date: '2026-12-01',
            });
            assert.ok(inverted.error);
            assert.match(inverted.error.message, /Tanggal mulai tidak boleh melebihi tanggal akhir/i);

            const invalidCalendar = dashboardOverviewQuerySchema.validate({
                period: 'custom',
                from_date: '2026-02-30',
                to_date: '2026-03-01',
            });
            assert.ok(invalidCalendar.error);

            const tooWide = dashboardOverviewQuerySchema.validate({
                period: 'custom',
                from_date: '2020-01-01',
                to_date: '2026-12-31',
            });
            assert.ok(tooWide.error);

            const ok = dashboardOverviewQuerySchema.validate({
                period: 'custom',
                from_date: '2026-12-01',
                to_date: '2026-12-14',
                trend_granularity: 'day',
            });
            assert.equal(ok.error, undefined);
            assert.equal(ok.value.from_date, '2026-12-01');
            assert.equal(ok.value.to_date, '2026-12-14');
        });

        it('rejects unknown query parameters', () => {
            const res = dashboardOverviewQuerySchema.validate({ period: 'all', evil: '1' });
            assert.ok(res.error);
        });
    });

    describe('dashboardFinanceDrilldownQuerySchema', () => {
        it('requires section and sets channel_kind/scope_type defaults', () => {
            assert.ok(dashboardFinanceDrilldownQuerySchema.validate({}).error);
            const ok = dashboardFinanceDrilldownQuerySchema.validate({ section: 'income' });
            assert.equal(ok.error, undefined);
            assert.equal(ok.value.section, 'income');
            assert.equal(ok.value.channel_kind, 'CONSIGNMENT');
            assert.equal(ok.value.scope_type, 'ALL');

            const expOk = dashboardFinanceDrilldownQuerySchema.validate({
                section: 'expense',
                category_id: VALID_UUID.toUpperCase(),
                scope_type: 'EVENT',
            });
            assert.equal(expOk.error, undefined);
            assert.equal(expOk.value.category_id, VALID_UUID);
        });
    });

    describe('dashboardProductsDrilldownQuerySchema', () => {
        it('enforces limit in {5, 10} and safe channel_name', () => {
            const ok = dashboardProductsDrilldownQuerySchema.validate({});
            assert.equal(ok.error, undefined);
            assert.equal(ok.value.channel_kind, 'CONSIGNMENT');
            assert.equal(ok.value.limit, 10);

            assert.equal(dashboardProductsDrilldownQuerySchema.validate({ limit: '5' }).value.limit, 5);
            assert.ok(dashboardProductsDrilldownQuerySchema.validate({ limit: '7' }).error);
            assert.ok(dashboardProductsDrilldownQuerySchema.validate({ channel_name: 'GoFood\0' }).error);
        });
    });

    describe('dashboardPriceHistoryQuerySchema', () => {
        it('inherits period validation and rejects unknown params', () => {
            const ok = dashboardPriceHistoryQuerySchema.validate({ period: 'all' });
            assert.equal(ok.error, undefined);
            assert.ok(dashboardPriceHistoryQuerySchema.validate({ period: 'all', extra: 'x' }).error);
        });
    });

    describe('dashboardFeedbackDrilldownQuerySchema', () => {
        it('validates view_mode, rating_filter, and limit 5..10', () => {
            const ok = dashboardFeedbackDrilldownQuerySchema.validate({});
            assert.equal(ok.error, undefined);
            assert.equal(ok.value.view_mode, 'event');
            assert.equal(ok.value.rating_filter, 'all');
            assert.equal(ok.value.limit, 10);

            assert.equal(
                dashboardFeedbackDrilldownQuerySchema.validate({
                    view_mode: 'source',
                    rating_filter: 'low',
                    source_label: 'Instagram',
                    limit: '7',
                }).error,
                undefined
            );
            assert.ok(dashboardFeedbackDrilldownQuerySchema.validate({ limit: '4' }).error);
            assert.ok(dashboardFeedbackDrilldownQuerySchema.validate({ limit: '11' }).error);
            assert.ok(dashboardFeedbackDrilldownQuerySchema.validate({ rating_filter: '0' }).error);
        });
    });
});
