const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createStockDeliverySchema,
    confirmDeliveryItemSchema,
    reportDiscrepancySchema,
    reviseDeliveryItemSchema,
    cancelDeliveryItemSchema,
    rescheduleDeliveryItemSchema,
    correctDailyStockSchema,
    listDailyStocksQuerySchema,
    listStockHistoryQuerySchema,
    listStockDeliveriesQuerySchema,
} = require('../../src/validators/stock.validator');

const UUID_1 = '00000000-0000-4000-8000-000000000010';
const UUID_2 = '00000000-0000-4000-8000-000000000020';

describe('stock.validator', () => {
    it('createStockDeliverySchema memvalidasi payload multi-produk, menormalisasi dispatch_note/sent_at, dan menolak duplikat/field asing', () => {
        const ok = createStockDeliverySchema.validate({
            period_id: UUID_1,
            target_date: '2026-06-15',
            dispatch_note: '   ',
            items: [
                { product_id: UUID_2, quantity: 25 },
            ],
        });
        assert.equal(ok.error, undefined);
        assert.equal(ok.value.dispatch_note, null);
        assert.equal(ok.value.sent_at, null);

        const withTz = createStockDeliverySchema.validate({
            period_id: UUID_1,
            target_date: '2026-06-15',
            dispatch_note: '  Batch pagi  ',
            sent_at: '2026-06-15T07:30:00.123456+07:00',
            items: [{ product_id: UUID_2, quantity: 10 }],
        });
        assert.equal(withTz.error, undefined);
        assert.equal(withTz.value.dispatch_note, 'Batch pagi');
        assert.equal(withTz.value.sent_at, '2026-06-15T07:30:00.123456+07:00');

        const dupProduct = createStockDeliverySchema.validate({
            period_id: UUID_1,
            target_date: '2026-06-15',
            items: [
                { product_id: UUID_2, quantity: 5 },
                { product_id: UUID_2.toUpperCase(), quantity: 10 },
            ],
        });
        assert.ok(dupProduct.error);

        const zeroQty = createStockDeliverySchema.validate({
            period_id: UUID_1,
            target_date: '2026-06-15',
            items: [{ product_id: UUID_2, quantity: 0 }],
        });
        assert.ok(zeroQty.error);

        const floatQty = createStockDeliverySchema.validate({
            period_id: UUID_1,
            target_date: '2026-06-15',
            items: [{ product_id: UUID_2, quantity: 1.5 }],
        });
        assert.ok(floatQty.error);

        const noTzSentAt = createStockDeliverySchema.validate({
            period_id: UUID_1,
            target_date: '2026-06-15',
            sent_at: '2026-06-15T07:30:00',
            items: [{ product_id: UUID_2, quantity: 5 }],
        });
        assert.ok(noTzSentAt.error);

        const unknownField = createStockDeliverySchema.validate({
            period_id: UUID_1,
            target_date: '2026-06-15',
            sent_by: UUID_1,
            items: [{ product_id: UUID_2, quantity: 5 }],
        });
        assert.ok(unknownField.error);

        for (const badItems of [[{}], [null], [{ product_id: 123, quantity: 5 }]]) {
            const malformed = createStockDeliverySchema.validate(
                {
                    period_id: UUID_1,
                    target_date: '2026-06-15',
                    items: badItems,
                },
                { abortEarly: false }
            );
            assert.ok(malformed.error);
            assert.doesNotMatch(malformed.error.message, /Cannot read properties/i);
            assert.doesNotMatch(malformed.error.message, /does not contain 1 required value/i);
        }
    });

    it('confirm, reportDiscrepancy, revise, cancel, dan reschedule schemas menegakkan tipe ketat & teks wajib non-blank', () => {
        const confirmOk = confirmDeliveryItemSchema.validate({
            version: 1,
            confirmation_reason: '   ',
            received_at: null,
        });
        assert.equal(confirmOk.error, undefined);
        assert.equal(confirmOk.value.confirmation_reason, null);
        assert.equal(confirmOk.value.received_at, null);

        const confirmBadTz = confirmDeliveryItemSchema.validate({
            version: 1,
            received_at: '2026-06-15T08:00:00',
        });
        assert.ok(confirmBadTz.error);

        const reportZeroOk = reportDiscrepancySchema.validate({
            version: 1,
            reported_quantity: 0,
            review_note: '  Box rusak semua  ',
        });
        assert.equal(reportZeroOk.error, undefined);
        assert.equal(reportZeroOk.value.review_note, 'Box rusak semua');

        const reportNeg = reportDiscrepancySchema.validate({
            version: 1,
            reported_quantity: -1,
            review_note: 'Kurang',
        });
        assert.ok(reportNeg.error);

        const reportBlankNote = reportDiscrepancySchema.validate({
            version: 1,
            reported_quantity: 5,
            review_note: '   ',
        });
        assert.ok(reportBlankNote.error);

        const reviseOk = reviseDeliveryItemSchema.validate({
            version: 2,
            quantity: 18,
            reason: '  Koreksi jumlah fisik  ',
        });
        assert.equal(reviseOk.error, undefined);

        const reviseZero = reviseDeliveryItemSchema.validate({
            version: 2,
            quantity: 0,
            reason: 'Nol',
        });
        assert.ok(reviseZero.error);

        const cancelBlank = cancelDeliveryItemSchema.validate({
            version: 1,
            cancel_reason: '   ',
        });
        assert.ok(cancelBlank.error);

        const rescheduleInvalidDate = rescheduleDeliveryItemSchema.validate({
            version: 1,
            target_date: '2026-02-30',
            reason: 'Pindah jadwal',
        });
        assert.ok(rescheduleInvalidDate.error);
    });

    it('correctDailyStockSchema & query schemas memvalidasi kombinasi kolom serta rentang tanggal', () => {
        const missingBalances = correctDailyStockSchema.validate({
            version: 1,
            reason: 'Opname',
        });
        assert.ok(missingBalances.error);

        const correctBoth = correctDailyStockSchema.validate({
            version: 1,
            initial_stock: 15,
            real_time_stock: 0,
            reason: '  Penyesuaian audit fisik  ',
        });
        assert.equal(correctBoth.error, undefined);

        const badRangeStocks = listDailyStocksQuerySchema.validate({
            from_date: '2026-06-20',
            to_date: '2026-06-10',
        });
        assert.ok(badRangeStocks.error);

        const okDeliveriesQuery = listStockDeliveriesQuerySchema.validate({
            period_id: UUID_1,
            item_status: 'NEEDS_REVIEW',
            from_date: '2026-06-01',
            to_date: '2026-06-10',
            sort_by: 'sent_at',
            sort_order: 'asc',
        });
        assert.equal(okDeliveriesQuery.error, undefined);

        const badHistoryQuery = listStockHistoryQuerySchema.validate({
            sort_order: 'invalid',
        });
        assert.ok(badHistoryQuery.error);
    });
});
