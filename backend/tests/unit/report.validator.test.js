const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    financialSummaryQuerySchema,
    salesBreakdownQuerySchema,
    productSalesQuerySchema,
    eventStockUtilizationQuerySchema,
} = require('../../src/validators/report.validator');

const UUID_1 = '550e8400-e29b-41d4-a716-446655440001';
const UUID_2 = '550e8400-e29b-41d4-a716-446655440002';

describe('report.validator', () => {
    it('menerima filter valid dan menolak rentang tanggal terbalik atau kalender invalid', () => {
        const okFin = financialSummaryQuerySchema.validate({
            from_date: '2026-11-01',
            to_date: '2026-11-30',
            channel_kind: 'CONSIGNMENT',
            partner_id: UUID_1,
        });
        assert.equal(okFin.error, undefined);

        const okProd = productSalesQuerySchema.validate({});
        assert.equal(okProd.error, undefined);
        assert.equal(okProd.value.page, 1);
        assert.equal(okProd.value.limit, 50);
        assert.equal(okProd.value.sort_by, 'total_units_sold');
        assert.equal(okProd.value.sort_order, 'desc');

        const okStock = eventStockUtilizationQuerySchema.validate({
            from_date: '2026-11-10',
            to_date: '2026-11-10',
            period_id: UUID_1,
            sort_by: 'received_stock',
            sort_order: 'ASC',
        });
        assert.equal(okStock.error, undefined);
        assert.equal(okStock.value.sort_order, 'asc');

        for (const schema of [
            financialSummaryQuerySchema,
            salesBreakdownQuerySchema,
            productSalesQuerySchema,
            eventStockUtilizationQuerySchema,
        ]) {
            assert.ok(schema.validate({ from_date: '2026-11-10', to_date: '2026-11-09' }).error);
            assert.ok(schema.validate({ from_date: '2026-02-30' }).error);
            assert.ok(schema.validate({ unknown_param: 'x' }).error);
        }
    });

    it('menolak kombinasi cakupan kontradiktif (konsinyasi vs event) dan UUID/enum invalid', () => {
        for (const schema of [
            financialSummaryQuerySchema,
            salesBreakdownQuerySchema,
            productSalesQuerySchema,
        ]) {
            assert.ok(schema.validate({ partner_id: UUID_1, period_id: UUID_2 }).error);
            assert.ok(schema.validate({ branch_id: UUID_1, event_id: UUID_2 }).error);
            assert.ok(schema.validate({ branch_id: UUID_1, channel_kind: 'EVENT' }).error);
            assert.ok(schema.validate({ period_id: UUID_1, channel_kind: 'ONLINE' }).error);
            assert.ok(schema.validate({ channel_id: 'not-uuid' }).error);
        }

        assert.ok(salesBreakdownQuerySchema.validate({ payment_method: 'CASH' }).error);
        assert.ok(productSalesQuerySchema.validate({ sort_by: 'profit_margin' }).error);
        assert.ok(eventStockUtilizationQuerySchema.validate({ sort_by: 'unknown_col' }).error);
        assert.ok(eventStockUtilizationQuerySchema.validate({ event_id: 'bad-uuid' }).error);

        // Rentang tanggal > 366 hari ditolak 400; tepat 366 hari diizinkan
        for (const schema of [
            financialSummaryQuerySchema,
            salesBreakdownQuerySchema,
            productSalesQuerySchema,
            eventStockUtilizationQuerySchema,
        ]) {
            assert.equal(
                schema.validate({ from_date: '2026-01-01', to_date: '2027-01-01' }).error,
                undefined
            );
            assert.ok(schema.validate({ from_date: '2026-01-01', to_date: '2027-01-02' }).error);
        }
    });
});
