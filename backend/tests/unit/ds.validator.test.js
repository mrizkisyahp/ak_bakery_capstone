const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    dsSalesItemsQuerySchema,
    dsDailyStocksQuerySchema,
    dsExpensesQuerySchema,
    dsCatalogQuerySchema,
    demandForecastBodySchema,
} = require('../../src/validators/ds.validator');

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';

describe('DS & Forecast Validator Unit Tests', () => {
    it('validates dsSalesItemsQuerySchema with defaults and rejects invalid scope conflicts', () => {
        const { error, value } = dsSalesItemsQuerySchema.validate({
            from_date: '2026-12-01',
            to_date: '2026-12-06',
            line_type: 'PACKAGE_COMPONENT',
        });
        assert.equal(error, undefined);
        assert.equal(value.include_void, 'false');
        assert.equal(value.page, 1);
        assert.equal(value.limit, 100);

        assert.ok(
            dsSalesItemsQuerySchema.validate({
                from_date: '2026-12-10',
                to_date: '2026-12-01',
            }).error
        );
        assert.ok(
            dsSalesItemsQuerySchema.validate({
                partner_id: UUID_1,
                event_id: UUID_2,
            }).error
        );
        assert.ok(
            dsSalesItemsQuerySchema.validate({
                branch_id: UUID_1,
                channel_kind: 'EVENT',
            }).error
        );
        assert.ok(dsSalesItemsQuerySchema.validate({ limit: 501 }).error);
        assert.ok(dsSalesItemsQuerySchema.validate({ token: 'leak' }).error);

        // Rentang tanggal > 731 hari dan offset window > 100000 baris ditolak
        assert.equal(
            dsSalesItemsQuerySchema.validate({ from_date: '2025-01-01', to_date: '2027-01-01' }).error,
            undefined
        );
        assert.ok(
            dsSalesItemsQuerySchema.validate({ from_date: '2025-01-01', to_date: '2027-01-02' }).error
        );
        assert.ok(dsSalesItemsQuerySchema.validate({ page: 201, limit: 500 }).error);
    });

    it('validates dsDailyStocksQuerySchema, dsExpensesQuerySchema, and dsCatalogQuerySchema', () => {
        assert.equal(
            dsDailyStocksQuerySchema.validate({ event_id: UUID_1, limit: 250 }).error,
            undefined
        );
        assert.ok(
            dsDailyStocksQuerySchema.validate({
                from_date: '2026-12-07',
                to_date: '2026-12-06',
            }).error
        );
        assert.ok(
            dsDailyStocksQuerySchema.validate({
                from_date: '2025-01-01',
                to_date: '2027-01-02',
            }).error
        );
        assert.ok(dsDailyStocksQuerySchema.validate({ page: 201, limit: 500 }).error);
        assert.ok(
            dsExpensesQuerySchema.validate({
                from_date: '2025-01-01',
                to_date: '2027-01-02',
            }).error
        );
        assert.ok(dsExpensesQuerySchema.validate({ page: 201, limit: 500 }).error);

        const expValid = dsExpensesQuerySchema.validate({
            report_treatment: 'UNCLASSIFIED',
            include_void: 'true',
        });
        assert.equal(expValid.error, undefined);
        assert.equal(expValid.value.include_void, 'true');
        assert.ok(
            dsExpensesQuerySchema.validate({
                partner_id: UUID_1,
                period_id: UUID_2,
            }).error
        );

        const catValid = dsCatalogQuerySchema.validate({});
        assert.equal(catValid.error, undefined);
        assert.equal(catValid.value.include_inactive, 'true');
        assert.ok(dsCatalogQuerySchema.validate({ include_inactive: 'yes' }).error);
    });

    it('validates demandForecastBodySchema limits and consignment-only scope constraints', () => {
        const defaultValid = demandForecastBodySchema.validate({});
        assert.equal(defaultValid.error, undefined);
        assert.equal(defaultValid.value.horizon_days, 14);

        const { error, value } = demandForecastBodySchema.validate({
            horizon_days: 7,
            as_of_date: '2026-12-08',
            product_ids: [UUID_1, UUID_2],
            channel_kind: 'CONSIGNMENT',
            partner_id: UUID_1,
        });
        assert.equal(error, undefined);
        assert.equal(value.horizon_days, 7);
        assert.equal(value.channel_kind, 'CONSIGNMENT');

        assert.ok(demandForecastBodySchema.validate({ horizon_days: 0 }).error);
        assert.ok(demandForecastBodySchema.validate({ horizon_days: 91 }).error);
        assert.ok(
            demandForecastBodySchema.validate({
                product_ids: [UUID_1, UUID_1],
            }).error
        );
        for (const unsupportedChannel of ['EVENT', 'ONLINE', 'DIRECT']) {
            assert.ok(
                demandForecastBodySchema.validate({
                    channel_kind: unsupportedChannel,
                }).error
            );
        }
        assert.ok(demandForecastBodySchema.validate({ event_id: UUID_1 }).error);
        assert.ok(demandForecastBodySchema.validate({ branch_id: UUID_1 }).error);
        assert.ok(demandForecastBodySchema.validate({ unknown_field: 1 }).error);
    });
});
